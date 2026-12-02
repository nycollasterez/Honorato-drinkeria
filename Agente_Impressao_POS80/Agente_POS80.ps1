# ==============================================================================
# Agente de Impressao Direta ESC/POS - Pompéia Drinkeria (POS-80)
# Roda em http://127.0.0.1:19191 sem depender de programas externos.
# ==============================================================================

$ErrorActionPreference = "Stop"
$Port = 19191
$DefaultPrinter = "POS-80"

# Carrega RawPrinterHelper via Winspool.drv (nativo do Windows)
$csharpCode = @"
using System;
using System.Runtime.InteropServices;

public class RawPrinterHelper {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
    public class DOCINFOA {
        [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
        [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
        [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
    }

    [DllImport("winspool.Drv", EntryPoint = "OpenPrinterA", SetLastError = true, CharSet = CharSet.Ansi, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool OpenPrinter([MarshalAs(UnmanagedType.LPStr)] string szPrinter, out IntPtr hPrinter, IntPtr pd);

    [DllImport("winspool.Drv", EntryPoint = "ClosePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool ClosePrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "StartDocPrinterA", SetLastError = true, CharSet = CharSet.Ansi, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool StartDocPrinter(IntPtr hPrinter, Int32 level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);

    [DllImport("winspool.Drv", EntryPoint = "EndDocPrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool EndDocPrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "StartPagePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool StartPagePrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "EndPagePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool EndPagePrinter(IntPtr hPrinter);

    [DllImport("winspool.Drv", EntryPoint = "WritePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
    public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, Int32 dwCount, out Int32 dwWritten);

    public static bool SendBytesToPrinter(string szPrinterName, byte[] bytes) {
        IntPtr pUnmanagedBytes = Marshal.AllocCoTaskMem(bytes.Length);
        Marshal.Copy(bytes, 0, pUnmanagedBytes, bytes.Length);
        IntPtr hPrinter = IntPtr.Zero;
        DOCINFOA di = new DOCINFOA();
        di.pDocName = "Pompeia Drinkeria - Cupom POS-80";
        di.pDataType = "RAW";
        bool bSuccess = false;
        if (OpenPrinter(szPrinterName.Normalize(), out hPrinter, IntPtr.Zero)) {
            if (StartDocPrinter(hPrinter, 1, di)) {
                if (StartPagePrinter(hPrinter)) {
                    int dwWritten = 0;
                    bSuccess = WritePrinter(hPrinter, pUnmanagedBytes, bytes.Length, out dwWritten);
                    EndPagePrinter(hPrinter);
                }
                EndDocPrinter(hPrinter);
            }
            ClosePrinter(hPrinter);
        }
        Marshal.FreeCoTaskMem(pUnmanagedBytes);
        return bSuccess;
    }
}
"@

Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition $csharpCode -Language CSharp

function Resolve-TargetPrinter {
    param([string]$RequestedName)
    $printers = [System.Drawing.Printing.PrinterSettings]::InstalledPrinters
    if (-not $printers -or $printers.Count -eq 0) { return $RequestedName }

    if ($RequestedName) {
        foreach ($p in $printers) {
            if ($p -eq $RequestedName) { return $p }
        }
    }

    foreach ($p in $printers) {
        if ($p -match "POS-80|POS80|ZPrinter|80mm|Thermal") { return $p }
    }

    $defaultSettings = New-Object System.Drawing.Printing.PrinterSettings
    if ($defaultSettings.PrinterName) { return $defaultSettings.PrinterName }

    return $RequestedName
}

$script:CachedPrinter = Resolve-TargetPrinter -RequestedName $DefaultPrinter

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "  AGENTE DE IMPRESSAO POS-80 - POMPEIA DRINKERIA" -ForegroundColor Green
Write-Host "  Escutando em http://127.0.0.1:$Port" -ForegroundColor White
$resolved = Resolve-TargetPrinter -RequestedName $DefaultPrinter
Write-Host "  Impressora detectada: $resolved" -ForegroundColor Yellow
Write-Host "  Mantenha esta janela minimizada (ou use o inicio automatico)." -ForegroundColor Gray
Write-Host "========================================================" -ForegroundColor Cyan

while ($listener.IsListening) {
    try {
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response

        # Headers CORS + Chrome Private Network Access (HTTPS -> localhost)
        $response.Headers.Add("Access-Control-Allow-Origin", "*")
        $response.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        $response.Headers.Add("Access-Control-Allow-Headers", "Content-Type, Access-Control-Request-Private-Network")
        $response.Headers.Add("Access-Control-Allow-Private-Network", "true")

        if ($request.HttpMethod -eq "OPTIONS") {
            $response.StatusCode = 204
            $response.Close()
            continue
        }

        $path = $request.Url.AbsolutePath.ToLower()

        if ($request.HttpMethod -eq "GET" -and $path -eq "/status") {
            $target = $script:CachedPrinter
            $safeTarget = if ($target) { $target.Replace('\', '\\').Replace('"', '\"') } else { "" }
            $json = "{`"success`":true,`"printer`":`"$safeTarget`",`"version`":`"1.1`"}"
            $buf = [System.Text.Encoding]::UTF8.GetBytes($json)
            $response.ContentType = "application/json; charset=utf-8"
            $response.StatusCode = 200
            $response.OutputStream.Write($buf, 0, $buf.Length)
            $response.Close()
            continue
        }

        if ($request.HttpMethod -eq "POST" -and $path -eq "/print") {
            $reader = New-Object System.IO.StreamReader($request.InputStream, [System.Text.Encoding]::UTF8)
            $body = $reader.ReadToEnd()
            $reader.Close()

            $payload = $body | ConvertFrom-Json
            $printerToUse = if ($payload.printerName -and $payload.printerName -eq $DefaultPrinter -and $script:CachedPrinter) {
                $script:CachedPrinter
            } elseif ($script:CachedPrinter -and -not $payload.printerName) {
                $script:CachedPrinter
            } else {
                $script:CachedPrinter
            }
            $bytes = [System.Convert]::FromBase64String($payload.rawBase64)

            $ok = [RawPrinterHelper]::SendBytesToPrinter($printerToUse, $bytes)
            $safeUsed = if ($printerToUse) { $printerToUse.Replace('\', '\\').Replace('"', '\"') } else { "" }
            if ($ok) {
                Write-Host "[$(Get-Date -Format 'HH:mm:ss')] Cupom impresso em '$printerToUse' ($($bytes.Length) bytes)" -ForegroundColor Green
                $json = "{`"success`":true,`"printer`":`"$safeUsed`"}"
                $response.StatusCode = 200
            } else {
                Write-Host "[$(Get-Date -Format 'HH:mm:ss')] ERRO ao imprimir em '$printerToUse'" -ForegroundColor Red
                $json = "{`"success`":false,`"error`":`"Falha ao enviar para $safeUsed`"}"
                $response.StatusCode = 500
            }

            $buf = [System.Text.Encoding]::UTF8.GetBytes($json)
            $response.ContentType = "application/json; charset=utf-8"
            $response.OutputStream.Write($buf, 0, $buf.Length)
            $response.Close()
            continue
        }

        $response.StatusCode = 404
        $response.Close()
    } catch {
        Write-Host "[ERRO] $_" -ForegroundColor Red
        try { $context.Response.StatusCode = 500; $context.Response.Close() } catch {}
    }
}
