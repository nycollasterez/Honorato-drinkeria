const AGENT_URLS = ['http://localhost:19191', 'http://127.0.0.1:19191'];

/**
 * Verifica se o Agente de Impressão Local POS-80 está ativo neste computador.
 */
export async function checkPrintAgentStatus(): Promise<{ active: boolean; printer?: string }> {
  for (const baseUrl of AGENT_URLS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      const res = await fetch(`${baseUrl}/status`, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.success) {
          return { active: true, printer: data.printer || 'POS-80' };
        }
      }
    } catch {
      // Tenta o próximo endpoint
    }
  }
  return { active: false };
}

/**
 * Tenta enviar comandos ESC/POS diretamente para o Agente de Impressão Local (POS-80).
 * Retorna true se imprimiu silenciosamente na impressora térmica, ou false se o agente não estiver rodando.
 */
export async function sendToLocalPrintAgent(rawBase64: string, printerName = 'POS-80'): Promise<boolean> {
  for (const baseUrl of AGENT_URLS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const res = await fetch(`${baseUrl}/print`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ printerName, rawBase64 }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.success) {
          console.info(`[POS-80] Cupom impresso diretamente via Agente (${baseUrl})`);
          return true;
        }
      }
    } catch (err) {
      console.warn(`[POS-80] Agente indisponível em ${baseUrl}:`, err);
    }
  }
  return false;
}

/**
 * Isola o conteúdo do cupom/relatório térmico diretamente no body (#thermal-print-root)
 * e oculta o #root durante a impressão padrão do navegador (fallback quando o agente não está ativo).
 */
export function printThermalElement(elementId: string): void {
  const source = document.getElementById(elementId);
  if (!source) {
    window.print();
    return;
  }

  let printRoot = document.getElementById('thermal-print-root');
  if (!printRoot) {
    printRoot = document.createElement('div');
    printRoot.id = 'thermal-print-root';
    document.body.appendChild(printRoot);
  }

  printRoot.innerHTML = '';
  const clone = source.cloneNode(true) as HTMLElement;
  clone.classList.remove('hidden');
  clone.style.display = 'block';
  printRoot.appendChild(clone);

  document.body.classList.remove('printing-thermal-receipt', 'printing-thermal-report');
  document.body.classList.add('printing-thermal-only');

  const cleanup = () => {
    document.body.classList.remove('printing-thermal-only');
    if (printRoot) {
      printRoot.innerHTML = '';
    }
    window.removeEventListener('afterprint', cleanup);
  };

  window.addEventListener('afterprint', cleanup);

  setTimeout(() => {
    window.print();
  }, 60);
}

/**
 * Tenta imprimir direto via Agente ESC/POS; se não estiver rodando neste dispositivo, usa o fallback HTML.
 */
export async function printThermalSmart(elementId: string, rawBase64: string): Promise<'agent' | 'browser'> {
  const printedByAgent = await sendToLocalPrintAgent(rawBase64);
  if (printedByAgent) {
    return 'agent';
  }
  printThermalElement(elementId);
  return 'browser';
}
