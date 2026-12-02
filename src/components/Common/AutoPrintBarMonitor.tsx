import React, { useEffect, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { checkPrintAgentStatus, sendToLocalPrintAgent } from '../../utils/thermalPrint';
import { buildBarOrderEscPos, buildComandaEscPos } from '../../utils/escpos';

const STORAGE_KEY = 'honorato_auto_print_bar';
const LEDGER_KEY = 'honorato_autoprinted_ledger_v1';

function claimPrintKey(uniqueKey: string): boolean {
  try {
    const raw = localStorage.getItem(LEDGER_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    if (list.includes(uniqueKey)) return false;
    const next = [...list.slice(-299), uniqueKey];
    localStorage.setItem(LEDGER_KEY, JSON.stringify(next));
    return true;
  } catch {
    return true;
  }
}

export const AutoPrintBarMonitor: React.FC = () => {
  const { comandas, currentUser } = useApp();
  const [enabled, setEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [agentOnline, setAgentOnline] = useState<boolean>(false);

  // Armazena quantidades já conhecidas de cada item ("comandaId:itemId" -> qty)
  const knownItemsRef = useRef<Map<string, number>>(new Map());
  // Armazena comandas que já estavam pagas para imprimir cupom apenas na transição
  const knownPaidRef = useRef<Set<string>>(new Set());
  const seededRef = useRef<boolean>(false);

  const isStaffTerminal = currentUser?.role === 'admin' || currentUser?.role === 'caixa';

  // Verifica periodicamente se o Agente POS-80 está ativo neste computador
  useEffect(() => {
    if (!isStaffTerminal) return;
    let active = true;

    const check = async () => {
      const res = await checkPrintAgentStatus();
      if (active) {
        setAgentOnline(res.active);
      }
    };

    check();
    const timer = setInterval(check, 20000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isStaffTerminal]);

  // Seed inicial ou monitor de novos lançamentos/fechamentos
  useEffect(() => {
    if (!isStaffTerminal || !enabled) {
      seededRef.current = false;
      return;
    }

    // Na primeira passagem após ativar, apenas registra o estado atual sem imprimir pedidos antigos
    if (!seededRef.current) {
      const itemMap = new Map<string, number>();
      const paidSet = new Set<string>();

      for (const cmd of comandas) {
        if (cmd.status === 'paga') {
          paidSet.add(cmd.id);
        }
        for (const item of cmd.items) {
          itemMap.set(`${cmd.id}:${item.id}`, item.quantity);
        }
      }

      knownItemsRef.current = itemMap;
      knownPaidRef.current = paidSet;
      seededRef.current = true;
      return;
    }

    // Detecta novos itens lançados (ou aumento de quantidade) e comandas recém-fechadas
    const printQueue: string[] = [];

    for (const cmd of comandas) {
      if (cmd.status === 'aberta' || cmd.status === 'fechando') {
        const newItems: Array<{ productName: string; quantity: number; notes?: string; addedBy?: string }> = [];

        for (const item of cmd.items) {
          const key = `${cmd.id}:${item.id}`;
          const prevQty = knownItemsRef.current.get(key) ?? 0;
          if (item.quantity > prevQty) {
            const ledgerKey = `item:${cmd.id}:${item.id}:${item.quantity}`;
            if (claimPrintKey(ledgerKey)) {
              newItems.push({
                productName: item.productName,
                quantity: item.quantity - prevQty,
                notes: item.notes,
                addedBy: (item as { addedBy?: string }).addedBy,
              });
            }
          }
          knownItemsRef.current.set(key, item.quantity);
        }

        if (newItems.length > 0) {
          printQueue.push(buildBarOrderEscPos(cmd, newItems));
        }
      } else if (cmd.status === 'paga') {
        // Garante que itens adicionados junto ao fechamento não disparem ficha separada após já paga
        for (const item of cmd.items) {
          knownItemsRef.current.set(`${cmd.id}:${item.id}`, item.quantity);
        }

        if (!knownPaidRef.current.has(cmd.id)) {
          knownPaidRef.current.add(cmd.id);
          if (claimPrintKey(`paid:${cmd.id}`)) {
            printQueue.push(buildComandaEscPos(cmd, 'cliente'));
          }
        }
      }
    }

    if (printQueue.length > 0) {
      (async () => {
        for (const rawBase64 of printQueue) {
          await sendToLocalPrintAgent(rawBase64);
        }
      })();
    }
  }, [comandas, enabled, isStaffTerminal]);

  if (!isStaffTerminal) return null;

  const handleToggle = async () => {
    if (!enabled) {
      const status = await checkPrintAgentStatus();
      setAgentOnline(status.active);
      if (!status.active) {
        alert(
          'Agente POS-80 não detectado neste computador.\n\nPara usar a Impressão Automática do Bar, execute o Agente POS-80 neste PC (Instalar_Inicio_Automatico.bat).'
        );
        return;
      }
      seededRef.current = false;
      setEnabled(true);
      try {
        localStorage.setItem(STORAGE_KEY, 'true');
      } catch {}
    } else {
      setEnabled(false);
      seededRef.current = false;
      try {
        localStorage.setItem(STORAGE_KEY, 'false');
      } catch {}
    }
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-[11px] font-semibold border transition-colors cursor-pointer ${
        enabled && agentOnline
          ? 'bg-emerald-950/60 border-emerald-500/60 text-emerald-300 hover:bg-emerald-900/60'
          : enabled
          ? 'bg-amber-950/60 border-amber-500/60 text-amber-300'
          : 'bg-[#13192f] border-[#253257] text-neutral-300 hover:text-white hover:border-[#ff5a1f]/50'
      }`}
      title={
        enabled && agentOnline
          ? 'Impressão automática ativa: novos drinks e comandas fechadas saem direto na POS-80'
          : 'Ativar impressão automática de pedidos lançados pelos garçons na POS-80'
      }
    >
      <span
        className={`w-2 h-2 rounded-full ${
          enabled && agentOnline
            ? 'bg-emerald-400 animate-pulse'
            : agentOnline
            ? 'bg-emerald-500/50'
            : 'bg-neutral-500'
        }`}
      />
      <Printer className="w-3.5 h-3.5" />
      <span className="hidden md:inline">
        {enabled ? 'Auto Bar: ON' : 'Auto Bar: OFF'}
      </span>
    </button>
  );
};
