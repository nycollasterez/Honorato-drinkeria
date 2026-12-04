import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { Comanda, PaymentMethod, PaymentSplit, EstablishmentReceipt } from '../../types';
import { CATEGORY_LABELS } from '../../data/initialData';
import { ReceiptModal } from '../Common/ReceiptModal';
import { ComandasHistoryModal } from '../Comandas/ComandasHistoryModal';
import { printThermalSmart } from '../../utils/thermalPrint';
import { buildCashClosingEscPos } from '../../utils/escpos';
import {
  CreditCard,
  QrCode,
  DollarSign,
  ArrowDownCircle,
  ArrowUpCircle,
  Clock,
  Printer,
  FileCheck,
  CheckCircle2,
  X,
  AlertCircle,
  ShoppingBag,
  Plus,
  Minus,
  Sparkles,
  FileText,
  ShieldCheck,
  Search,
  Calendar,
  ListFilter,
  ChevronLeft,
} from 'lucide-react';

export const CaixaView: React.FC = () => {
  const {
    comandas,
    transactions,
    cashRegister,
    establishmentReceipts,
    closeComandaAndPay,
    cancelComanda,
    currentUser,
    registerDirectSale,
    addCashMovement,
    openCashRegister,
    closeCashRegister,
    clearComandasOnCashClose,
    setClearComandasOnCashClose,
    products,
    setSelectedComandaId,
    setActiveView,
  } = useApp();

  const [activeTab, setActiveTab] = useState<'comandas' | 'balcao' | 'pagas_hoje' | 'movimentacoes' | 'vias_arquivo' | 'fechamento'>('comandas');
  const [selectedComandaToPay, setSelectedComandaToPay] = useState<Comanda | null>(null);
  const [mobileCaixaTab, setMobileCaixaTab] = useState<'list' | 'pagamento'>('list');
  const paymentPanelRef = useRef<HTMLDivElement>(null);
  const [openCashAmount, setOpenCashAmount] = useState<string>('0.00');
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState<boolean>(false);

  // Payment process state
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pix');
  const [discountInput, setDiscountInput] = useState<string>('');
  const [payAmountInput, setPayAmountInput] = useState<string>('');
  const [partialFeedback, setPartialFeedback] = useState<string | null>(null);
  const [cashAmountReceived, setCashAmountReceived] = useState<string>('');
  const [isSplitPayment, setIsSplitPayment] = useState<boolean>(false);
  const [splitMethod1, setSplitMethod1] = useState<PaymentMethod>('pix');
  const [splitAmount1, setSplitAmount1] = useState<string>('');
  const [splitMethod2, setSplitMethod2] = useState<PaymentMethod>('cartao_credito');

  // Cancel modal state
  const [isCancelModalOpen, setIsCancelModalOpen] = useState<boolean>(false);
  const [cancelReason, setCancelReason] = useState<string>('');

  // Direct counter sale state
  const [directSaleCart, setDirectSaleCart] = useState<{ productId: string; quantity: number }[]>([]);
  const [directSalePaymentMethod, setDirectSalePaymentMethod] = useState<PaymentMethod>('pix');
  const [directSaleCashReceived, setDirectSaleCashReceived] = useState<string>('');
  const [directSaleSearch, setDirectSaleSearch] = useState<string>('');

  // Cash movement modal
  const [isMovementModalOpen, setIsMovementModalOpen] = useState<boolean>(false);
  const [movementType, setMovementType] = useState<'suprimento' | 'sangria'>('sangria');
  const [movementAmount, setMovementAmount] = useState<string>('');
  const [movementDesc, setMovementDesc] = useState<string>('');

  // Receipt modal for paid comanda
  const [receiptComanda, setReceiptComanda] = useState<Comanda | null>(null);

  // Archive receipts state (30-day retention)
  const [receiptsSearch, setReceiptsSearch] = useState<string>('');
  const [receiptsDateFilter, setReceiptsDateFilter] = useState<string>('');
  const [archiveReceiptToView, setArchiveReceiptToView] = useState<EstablishmentReceipt | null>(null);
  const [archiveReceiptMode, setArchiveReceiptMode] = useState<'cliente' | 'estabelecimento'>('cliente');

  const formatPrice = (val: number | string | undefined | null) => {
    if (val === undefined || val === null) return 'R$ 0,00';
    const num = typeof val === 'number' ? val : parseFloat(String(val).replace(',', '.')) || 0;
    return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  };

  const getCustomerDisplayName = (cmd?: Comanda | null) => {
    if (!cmd || !cmd.customerName) return null;
    const name = cmd.customerName.trim();
    if (!name || /^mesa(\s*\d+)?$/i.test(name)) return null;
    return name;
  };

  useEffect(() => {
    const handleAfterPrint = () => {
      document.body.classList.remove('printing-thermal-receipt');
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      document.body.classList.remove('printing-thermal-receipt');
    };
  }, []);

  const handlePrintCloseShift = async () => {
    const rawBase64 = buildCashClosingEscPos(cashRegister);
    await printThermalSmart('thermal-cash-report', rawBase64);
  };

  // Open & closing comandas ready for checkout
  const pendingComandas = useMemo(() => {
    return comandas.filter((c) => c.status === 'aberta' || c.status === 'fechando');
  }, [comandas]);

  // Comandas finalizadas como pagas hoje (ou na sessão atual)
  const paidComandasToday = useMemo(() => {
    const todayLocal = new Date().toLocaleDateString('pt-BR');
    return comandas
      .filter((c) => {
        if (c.status !== 'paga') return false;
        if (cashRegister.sessionId && c.cashRegisterSessionId === cashRegister.sessionId) {
          return true;
        }
        const refDate = c.closedAt || c.openedAt;
        if (!refDate) return false;
        return new Date(refDate).toLocaleDateString('pt-BR') === todayLocal;
      })
      .sort((a, b) => new Date(b.closedAt || b.openedAt).getTime() - new Date(a.closedAt || a.openedAt).getTime());
  }, [comandas, cashRegister.sessionId]);

  const activeSelectedComanda = useMemo(() => {
    if (!selectedComandaToPay) return null;
    return comandas.find((c) => c.id === selectedComandaToPay.id) || selectedComandaToPay;
  }, [comandas, selectedComandaToPay]);

  // Compute selected comanda gross, discount, paidSoFar and remaining
  const selectedComandaGrossTotal = useMemo(() => {
    if (!activeSelectedComanda) return 0;
    const subtotal = activeSelectedComanda.items.reduce(
      (acc, i) => acc + i.unitPrice * i.quantity,
      0
    );
    return activeSelectedComanda.includeServiceCharge
      ? subtotal + (subtotal * activeSelectedComanda.serviceChargePercent) / 100
      : subtotal;
  }, [activeSelectedComanda]);

  const effectiveDiscount = useMemo(() => {
    const typed = parseFloat(discountInput.replace(',', '.'));
    const raw = Number.isFinite(typed) ? typed : (activeSelectedComanda?.discountAmount || 0);
    return Math.max(0, Math.min(selectedComandaGrossTotal, raw));
  }, [discountInput, activeSelectedComanda, selectedComandaGrossTotal]);

  const selectedComandaTotal = useMemo(() => {
    return Math.max(0, selectedComandaGrossTotal - effectiveDiscount);
  }, [selectedComandaGrossTotal, effectiveDiscount]);

  const alreadyPaidOnComanda = activeSelectedComanda?.paidSoFar || 0;

  const remainingToPay = useMemo(() => {
    return Math.max(0, selectedComandaTotal - alreadyPaidOnComanda);
  }, [selectedComandaTotal, alreadyPaidOnComanda]);

  const amountToPayNow = useMemo(() => {
    if (isSplitPayment) return remainingToPay;
    const parsed = parseFloat(payAmountInput.replace(',', '.'));
    if (!payAmountInput.trim() || !Number.isFinite(parsed) || parsed <= 0) {
      return remainingToPay;
    }
    return Math.min(remainingToPay, parsed);
  }, [payAmountInput, remainingToPay, isSplitPayment]);

  // Cash change calculation (relative to amount being paid NOW)
  const cashChange = useMemo(() => {
    const received = parseFloat(cashAmountReceived.replace(',', '.')) || 0;
    if (received > amountToPayNow) {
      return received - amountToPayNow;
    }
    return 0;
  }, [cashAmountReceived, amountToPayNow]);

  // Direct sale cart total
  const directSaleTotal = useMemo(() => {
    return directSaleCart.reduce((acc, item) => {
      const prod = products.find((p) => p.id === item.productId);
      return acc + (prod ? prod.price * item.quantity : 0);
    }, 0);
  }, [directSaleCart, products]);

  // Filtered establishment receipts (last 30 days) with text & day/date filter
  const filteredArchiveReceipts = useMemo(() => {
    const q = receiptsSearch.trim().toLowerCase();
    const d = receiptsDateFilter.trim();

    return establishmentReceipts.filter((r) => {
      // Date filter check
      if (d) {
        const itemDateStr = r.createdAt.split('T')[0];
        if (itemDateStr !== d) return false;
      }

      // Text search check
      if (q) {
        const matchesNum = r.comandaNumber.toString().includes(q);
        const matchesIdent = r.identifier.toLowerCase().includes(q);
        const matchesCustomer = r.customerName?.toLowerCase().includes(q) || false;
        const matchesAuth = r.authCode.toLowerCase().includes(q);
        return matchesNum || matchesIdent || matchesCustomer || matchesAuth;
      }

      return true;
    });
  }, [establishmentReceipts, receiptsSearch, receiptsDateFilter]);

  const filteredArchiveTotal = useMemo(() => {
    return filteredArchiveReceipts.reduce((sum, r) => sum + r.totalAmount, 0);
  }, [filteredArchiveReceipts]);

  // Convert selected archive receipt to Comanda shape for printing in ReceiptModal
  const receiptFromArchive: Comanda | null = useMemo(() => {
    if (!archiveReceiptToView) return null;
    return {
      id: archiveReceiptToView.comandaId || archiveReceiptToView.transactionId,
      number: archiveReceiptToView.comandaNumber,
      identifier: archiveReceiptToView.identifier,
      customerName: archiveReceiptToView.customerName,
      status: 'paga',
      items: archiveReceiptToView.items.map((it, idx) => ({
        id: `arch-${idx}`,
        productId: '',
        productName: it.name,
        unitPrice: it.price,
        quantity: it.quantity,
        addedAt: archiveReceiptToView.createdAt,
      })),
      openedAt: archiveReceiptToView.createdAt,
      closedAt: archiveReceiptToView.createdAt,
      includeServiceCharge: archiveReceiptToView.serviceCharge > 0,
      serviceChargePercent: 10,
      paymentMethod: archiveReceiptToView.paymentMethod,
      totalPaid: archiveReceiptToView.totalAmount,
    };
  }, [archiveReceiptToView]);

  // Seleção direta de comanda para recebimento com auto-scroll no mobile
  const handleSelectComandaToPay = (cmd: Comanda) => {
    setSelectedComandaToPay(cmd);
    setCashAmountReceived('');
    setDiscountInput(cmd.discountAmount ? cmd.discountAmount.toFixed(2) : '');
    const sub = cmd.items.reduce((acc, i) => acc + i.unitPrice * i.quantity, 0);
    const gross = cmd.includeServiceCharge ? sub + (sub * cmd.serviceChargePercent) / 100 : sub;
    const rem = Math.max(0, gross - (cmd.discountAmount || 0) - (cmd.paidSoFar || 0));
    setPayAmountInput(rem.toFixed(2));
    setPartialFeedback(null);
    setIsSplitPayment(false);
    setMobileCaixaTab('pagamento');
    setTimeout(() => {
      paymentPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  // Handle Checkout of Comanda (full or partial)
  const handleConfirmComandaPayment = () => {
    if (!activeSelectedComanda) return;

    const paymentChosen: PaymentMethod = isSplitPayment ? 'misto' : paymentMethod;
    let result: { status: 'partial' | 'paid'; remaining: number; paidNow: number };

    if (isSplitPayment) {
      const amt1 = parseFloat(splitAmount1.replace(',', '.')) || 0;
      const amt2 = remainingToPay - amt1;
      const splits: PaymentSplit[] = [
        { method: splitMethod1, amount: amt1 },
        { method: splitMethod2, amount: Math.max(0, amt2) },
      ];
      result = closeComandaAndPay(
        activeSelectedComanda.id,
        'misto',
        splits,
        undefined,
        effectiveDiscount,
        remainingToPay
      );
    } else {
      const received = parseFloat(cashAmountReceived.replace(',', '.')) || undefined;
      result = closeComandaAndPay(
        activeSelectedComanda.id,
        paymentMethod,
        undefined,
        received,
        effectiveDiscount,
        amountToPayNow
      );
    }

    if (result.status === 'partial') {
      setPartialFeedback(
        `Recebido ${formatPrice(result.paidNow)}! Restante na comanda: ${formatPrice(result.remaining)}`
      );
      setPayAmountInput(result.remaining.toFixed(2));
      setCashAmountReceived('');
      return;
    }

    const paidComandaToReceipt: Comanda = {
      ...activeSelectedComanda,
      status: 'paga',
      closedAt: new Date().toISOString(),
      discountAmount: effectiveDiscount,
      paymentMethod: alreadyPaidOnComanda > 0 ? 'misto' : paymentChosen,
      totalPaid: selectedComandaTotal,
    };

    setReceiptComanda(paidComandaToReceipt);
    setSelectedComandaToPay(null);
    setCashAmountReceived('');
    setDiscountInput('');
    setPayAmountInput('');
    setPartialFeedback(null);
    setIsSplitPayment(false);
    setMobileCaixaTab('list');
  };

  const handleConfirmCancellationInCaixa = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSelectedComanda) return;
    if (!cancelReason.trim()) {
      alert('O motivo do cancelamento é obrigatório.');
      return;
    }
    const userName = currentUser?.name || 'Caixa';
    cancelComanda(activeSelectedComanda.id, cancelReason.trim(), userName);
    setCancelReason('');
    setIsCancelModalOpen(false);
    setSelectedComandaToPay(null);
    setMobileCaixaTab('list');
  };

  // Direct sale helper functions
  const handleAddToCart = (productId: string) => {
    setDirectSaleCart((prev) => {
      const existing = prev.find((i) => i.productId === productId);
      if (existing) {
        return prev.map((i) =>
          i.productId === productId ? { ...i, quantity: i.quantity + 1 } : i
        );
      }
      return [...prev, { productId, quantity: 1 }];
    });
  };

  const handleUpdateCartQty = (productId: string, delta: number) => {
    setDirectSaleCart((prev) =>
      prev
        .map((i) => {
          if (i.productId === productId) {
            const newQty = i.quantity + delta;
            return newQty > 0 ? { ...i, quantity: newQty } : null;
          }
          return i;
        })
        .filter(Boolean) as { productId: string; quantity: number }[]
    );
  };

  const handleFinishDirectSale = () => {
    if (directSaleCart.length === 0) return;
    const received = parseFloat(directSaleCashReceived.replace(',', '.')) || undefined;
    registerDirectSale(directSaleCart, directSalePaymentMethod, received);
    setDirectSaleCart([]);
    setDirectSaleCashReceived('');
    alert('Venda de balcão concluída com sucesso!');
  };

  const handleCreateCashMovement = (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(movementAmount.replace(',', '.')) || 0;
    if (val <= 0 || !movementDesc.trim()) return;

    addCashMovement(movementType, val, movementDesc);
    setMovementAmount('');
    setMovementDesc('');
    setIsMovementModalOpen(false);
  };

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#0c1122] text-white p-4 sm:p-6 lg:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1f2945] pb-4">
          <h1 className="font-editorial text-2xl font-bold text-white">
            Caixa & PDV
          </h1>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsHistoryModalOpen(true)}
              className="px-3 py-1.5 border border-[#253257] bg-[#1a2342] hover:bg-[#202b50] text-xs font-semibold text-white flex items-center gap-1.5 rounded cursor-pointer transition-colors"
              title="Consultar histórico geral de comandas"
            >
              <Clock className="w-3.5 h-3.5 text-orange-400" />
              <span>Histórico de Comandas</span>
            </button>

            <button
              onClick={() => setIsMovementModalOpen(true)}
              className="px-3 py-1.5 border border-[#253257] bg-[#1a2342] hover:bg-[#202b50] text-xs font-semibold text-white flex items-center gap-1.5 rounded cursor-pointer transition-colors"
            >
              <DollarSign className="w-3.5 h-3.5" />
              <span>Sangria / Suprimento</span>
            </button>
          </div>
        </div>

        {/* Financial KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-[#13192f] border border-[#1f2945] p-4 space-y-1 rounded-lg">
            <span className="text-[10px] text-neutral-300 uppercase tracking-wider block">
              Faturado Hoje
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono text-white">
              {formatPrice(cashRegister.totalRevenue)}
            </span>
            <p className="text-[10px] text-neutral-400">
              {cashRegister.totalServiceCharge > 0 ? `Serviço histórico: ${formatPrice(cashRegister.totalServiceCharge)}` : 'Sem taxa de serviço'}
            </p>
          </div>

          <div className="bg-[#13192f] border border-[#1f2945] p-4 space-y-1">
            <span className="text-[10px] text-neutral-300 uppercase tracking-wider block">
              Gaveta (Espécie)
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono text-white">
              {formatPrice(cashRegister.currentCashBalance)}
            </span>
            <p className="text-[10px] text-neutral-400">Fundo + Entradas</p>
          </div>

          <div className="bg-[#13192f] border border-[#1f2945] p-4 space-y-1">
            <span className="text-[10px] text-neutral-300 uppercase tracking-wider block">
              PIX
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono text-white">
              {formatPrice(cashRegister.byPaymentMethod.pix)}
            </span>
            <p className="text-[10px] text-neutral-400">Instantâneo</p>
          </div>

          <div className="bg-[#13192f] border border-[#1f2945] p-4 space-y-1">
            <span className="text-[10px] text-neutral-300 uppercase tracking-wider block">
              Cartões
            </span>
            <span className="text-xl sm:text-2xl font-bold font-mono text-white">
              {formatPrice(
                cashRegister.byPaymentMethod.cartao_credito +
                  cashRegister.byPaymentMethod.cartao_debito
              )}
            </span>
            <p className="text-[10px] text-neutral-400">Débito + Crédito</p>
          </div>
        </div>

        {/* Cash Register Open/Closed Status Bar */}
        {!cashRegister.isOpen ? (
          <div className="bg-[#13192f] border border-[#253257] p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 border border-[#303f6b] bg-[#1a2342] flex items-center justify-center text-white shrink-0">
                <Clock className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-white">Caixa Fechado</h3>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <input
                type="number"
                step="0.01"
                placeholder="Fundo R$"
                value={openCashAmount}
                onChange={(e) => setOpenCashAmount(e.target.value)}
                className="bg-[#1a2342] border border-[#253257] px-3 py-2 text-xs text-white font-mono w-32 focus:outline-none focus:border-[#ff5a1f] text-center"
              />
              <button
                type="button"
                onClick={() => {
                  const amt = parseFloat(openCashAmount.replace(',', '.')) || 0;
                  openCashRegister(amt);
                }}
                className="px-4 py-2 bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold font-bold uppercase text-xs hover:bg-neutral-200 transition-colors whitespace-nowrap cursor-pointer"
              >
                Abrir Caixa
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-[#13192f] border border-[#1f2945] p-3 sm:p-4 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
              <span className="font-semibold text-white">Turno de Caixa Aberto</span>
              <span className="text-neutral-400">·</span>
              <span className="text-neutral-300">Fundo: {formatPrice(cashRegister.initialCash)}</span>
            </div>
            <button
              onClick={() => setActiveTab('fechamento')}
              className="text-neutral-300 hover:text-white underline cursor-pointer text-[11px]"
            >
              Ir para Fechamento de Turno
            </button>
          </div>
        )}

        {/* Tab Selector */}
        <div className="flex flex-wrap border-b border-[#1f2945] space-x-2 text-xs">
          <button
            onClick={() => setActiveTab('comandas')}
            className={`py-2.5 px-3 sm:px-4 font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'comandas'
                ? 'border-[#ff5a1f] text-[#ff5a1f]'
                : 'border-transparent text-neutral-300 hover:text-white'
            }`}
          >
            Fechar Comanda ({pendingComandas.length})
          </button>
          <button
            onClick={() => setActiveTab('balcao')}
            className={`py-2.5 px-3 sm:px-4 font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'balcao'
                ? 'border-[#ff5a1f] text-[#ff5a1f]'
                : 'border-transparent text-neutral-300 hover:text-white'
            }`}
          >
            Venda Rápida de Balcão
          </button>
          <button
            onClick={() => setActiveTab('pagas_hoje')}
            className={`py-2.5 px-3 sm:px-4 font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'pagas_hoje'
                ? 'border-[#ff5a1f] text-[#ff5a1f] font-bold'
                : 'border-transparent text-neutral-300 hover:text-white'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Pagas Hoje</span>
            <span className="px-1.5 py-0.2 text-[10px] bg-[#1a2342] border border-[#253257] text-emerald-400 font-mono">
              {paidComandasToday.length}
            </span>
          </button>
          <button
            onClick={() => setActiveTab('movimentacoes')}
            className={`py-2.5 px-3 sm:px-4 font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'movimentacoes'
                ? 'border-[#ff5a1f] text-[#ff5a1f]'
                : 'border-transparent text-neutral-300 hover:text-white'
            }`}
          >
            Histórico & Movimentações
          </button>
          <button
            onClick={() => setActiveTab('vias_arquivo')}
            className={`py-2.5 px-3 sm:px-4 font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'vias_arquivo'
                ? 'border-[#ff5a1f] text-[#ff5a1f] font-bold'
                : 'border-transparent text-neutral-300 hover:text-white'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Arquivo de Vias (30 Dias)</span>
            <span className="px-1.5 py-0.2 text-[10px] bg-[#1a2342] border border-[#253257] text-white font-mono">
              {establishmentReceipts.length}
            </span>
          </button>
          <button
            onClick={() => setActiveTab('fechamento')}
            className={`py-2.5 px-3 sm:px-4 font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'fechamento'
                ? 'border-[#ff5a1f] text-[#ff5a1f]'
                : 'border-transparent text-neutral-300 hover:text-white'
            }`}
          >
            Relatório de Fechamento
          </button>
        </div>

        {/* TAB 1: FECHAR COMANDAS */}
        {activeTab === 'comandas' && (
          <div className="space-y-4">
            {/* Mobile View Switcher (Em telas de celular/tablet para abrir direto a comanda ao clicar) */}
            <div className="lg:hidden flex items-center bg-[#13192f] border border-[#1f2945] p-1 rounded-xl shadow-sm">
              <button
                type="button"
                onClick={() => setMobileCaixaTab('list')}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                  mobileCaixaTab === 'list'
                    ? 'bg-[#ff5a1f] text-white font-bold shadow-md shadow-[#ff5a1f]/30'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                <ListFilter className="w-3.5 h-3.5" />
                <span>Lista de Contas ({pendingComandas.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setMobileCaixaTab('pagamento')}
                disabled={!selectedComandaToPay}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                  mobileCaixaTab === 'pagamento'
                    ? 'bg-[#ff5a1f] text-white font-bold shadow-md shadow-[#ff5a1f]/30'
                    : 'text-neutral-400 hover:text-white'
                } ${!selectedComandaToPay ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>{selectedComandaToPay ? `Comanda ${selectedComandaToPay.number} (Receber)` : 'Receber'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* List of open/fechando comandas */}
              <div className={`lg:col-span-5 space-y-3 ${mobileCaixaTab === 'pagamento' ? 'hidden lg:block' : 'block'}`}>
                <h3 className="text-xs uppercase tracking-wider font-bold text-neutral-300">
                  Comandas Pendentes
                </h3>

                {pendingComandas.length === 0 ? (
                  <div className="p-8 text-center border border-[#1f2945] bg-[#13192f] text-neutral-300 space-y-2">
                    <CheckCircle2 className="w-8 h-8 mx-auto text-white" />
                    <p className="text-xs text-white font-medium">Todas as contas estão pagas</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {pendingComandas.map((cmd) => {
                      const isSelected = selectedComandaToPay?.id === cmd.id;
                      const sub = cmd.items.reduce((acc, i) => acc + i.unitPrice * i.quantity, 0);
                      const gross = cmd.includeServiceCharge ? sub + (sub * cmd.serviceChargePercent) / 100 : sub;
                      const paidSoFar = cmd.paidSoFar || 0;
                      const disc = cmd.discountAmount || 0;
                      const rem = Math.max(0, gross - disc - paidSoFar);

                      return (
                        <div
                          key={cmd.id}
                          onClick={() => handleSelectComandaToPay(cmd)}
                          className={`p-4 border transition-all cursor-pointer flex items-center justify-between rounded-lg ${
                            isSelected
                              ? 'bg-[#1a2342] border-[#ff5a1f] ring-1 ring-[#ff5a1f]/40'
                              : 'bg-[#13192f] border-[#1f2945] hover:border-[#253257]'
                          }`}
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-bold px-1.5 py-0.5 bg-[#0c1122] border border-[#253257] text-white rounded">
                                Comanda {cmd.number}
                              </span>
                              {getCustomerDisplayName(cmd) && (
                                <span className="font-semibold text-sm text-white truncate">
                                  Cliente: <span className="text-[#ff723f]">{getCustomerDisplayName(cmd)}</span>
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-neutral-300">
                              {cmd.items.length} itens consumidos
                              {paidSoFar > 0 && (
                                <span className="ml-2 text-emerald-400 font-semibold">
                                  · Já pago: {formatPrice(paidSoFar)}
                                </span>
                              )}
                            </p>
                          </div>

                          <div className="text-right">
                            <span className="text-base font-bold text-white block font-mono">
                              {formatPrice(rem)}
                            </span>
                            <span
                              className={`text-[10px] uppercase font-bold px-2 py-0.5 border rounded ${
                                cmd.status === 'fechando'
                                  ? 'bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold border-[#ff5a1f]'
                                  : 'bg-[#1a2342] text-neutral-300 border-[#253257]'
                              }`}
                            >
                              {cmd.status === 'fechando' ? 'Pediu a Conta' : 'Aberta'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Payment Settlement Pane */}
              <div ref={paymentPanelRef} className={`lg:col-span-7 ${mobileCaixaTab === 'list' ? 'hidden lg:block' : 'block'}`}>
                {activeSelectedComanda ? (
                  <div className="bg-[#13192f] border border-[#1f2945] p-5 sm:p-6 space-y-5 rounded-xl shadow-sm">
                    {/* Botão voltar no celular */}
                    <div className="lg:hidden pb-1">
                      <button
                        type="button"
                        onClick={() => setMobileCaixaTab('list')}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-neutral-300 hover:text-white py-1.5 px-3 bg-[#1a2342] border border-[#253257] rounded-lg cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4 text-[#ff5a1f]" />
                        <span>Voltar para Lista de Contas</span>
                      </button>
                    </div>

                    {/* Partial payment feedback banner */}
                    {partialFeedback && (
                      <div className="p-3 bg-emerald-950/60 border border-emerald-500/50 rounded-lg text-xs text-emerald-200 font-semibold flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>{partialFeedback}</span>
                      </div>
                    )}

                    {/* Header of selected */}
                    <div className="pb-4 border-b border-[#1f2945] flex justify-between items-start gap-4">
                      <div>
                        <span className="text-[11px] text-neutral-300 uppercase tracking-wider block">
                          Recebimento de Comanda
                        </span>
                        <h2 className="font-editorial text-2xl font-bold text-white flex items-center gap-2 flex-wrap">
                          <span>Comanda {activeSelectedComanda.number}</span>
                          {getCustomerDisplayName(activeSelectedComanda) && (
                            <span className="text-base font-normal text-neutral-300">
                              · Cliente: <strong className="text-white font-bold">{getCustomerDisplayName(activeSelectedComanda)}</strong>
                            </span>
                          )}
                        </h2>
                      </div>

                      <div className="text-right shrink-0 space-y-0.5">
                        <span className="text-xs text-neutral-300 block">
                          {alreadyPaidOnComanda > 0 ? 'Restante a Pagar' : 'Total a Pagar'}
                        </span>
                        <span className="text-2xl font-bold text-orange-400 font-mono block">
                          {formatPrice(remainingToPay)}
                        </span>
                        {(effectiveDiscount > 0 || alreadyPaidOnComanda > 0) && (
                          <span className="text-[10px] text-neutral-400 block font-mono">
                            Bruto: {formatPrice(selectedComandaGrossTotal)}
                            {effectiveDiscount > 0 ? ` · Desc: -${formatPrice(effectiveDiscount)}` : ''}
                            {alreadyPaidOnComanda > 0 ? ` · Pago: ${formatPrice(alreadyPaidOnComanda)}` : ''}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Items breakdown mini */}
                    <div className="p-3 bg-[#1a2342] border border-[#1f2945] max-h-36 overflow-y-auto text-xs space-y-1 rounded-lg">
                      {activeSelectedComanda.items.map((i) => (
                        <div key={i.id} className="flex justify-between text-neutral-300">
                          <span>{i.quantity}x {i.productName}</span>
                          <span className="font-mono">{formatPrice(i.unitPrice * i.quantity)}</span>
                        </div>
                      ))}
                      {activeSelectedComanda.includeServiceCharge && activeSelectedComanda.serviceChargePercent > 0 && (
                        <div className="flex justify-between text-neutral-300 pt-1 border-t border-[#1f2945] text-[11px]">
                          <span>Serviço ({activeSelectedComanda.serviceChargePercent}%):</span>
                          <span className="font-mono">
                            {formatPrice(
                              (activeSelectedComanda.items.reduce((acc, i) => acc + i.unitPrice * i.quantity, 0) *
                                activeSelectedComanda.serviceChargePercent) /
                                100
                            )}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Barra de Desconto */}
                    <div className="p-3 bg-[#10172e] border border-[#253257] rounded-lg space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-neutral-200 uppercase tracking-wider text-[11px]">
                          Desconto (opcional)
                        </span>
                        <div className="flex items-center gap-1">
                          {[0, 5, 10, 15].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => {
                                const val = pct === 0 ? '' : ((selectedComandaGrossTotal * pct) / 100).toFixed(2);
                                setDiscountInput(val);
                                const newNet = Math.max(0, selectedComandaGrossTotal - (pct === 0 ? 0 : (selectedComandaGrossTotal * pct) / 100));
                                const newRem = Math.max(0, newNet - alreadyPaidOnComanda);
                                setPayAmountInput(newRem.toFixed(2));
                              }}
                              className="px-2 py-0.5 text-[10px] font-semibold bg-[#1a2342] hover:bg-[#253257] border border-[#253257] text-neutral-300 hover:text-white rounded cursor-pointer"
                            >
                              {pct === 0 ? 'Sem desc.' : `${pct}%`}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-neutral-400 font-mono text-xs">R$</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max={selectedComandaGrossTotal}
                          placeholder="0,00"
                          value={discountInput}
                          onChange={(e) => {
                            setDiscountInput(e.target.value);
                            const d = Math.max(0, Math.min(selectedComandaGrossTotal, parseFloat(e.target.value.replace(',', '.')) || 0));
                            const newRem = Math.max(0, selectedComandaGrossTotal - d - alreadyPaidOnComanda);
                            setPayAmountInput(newRem.toFixed(2));
                          }}
                          className="w-full bg-[#0c1122] border border-[#253257] px-3 py-1.5 text-white font-mono text-sm rounded focus:outline-none focus:border-[#ff5a1f]"
                        />
                      </div>
                    </div>

                    {/* Split toggle */}
                    <div className="flex items-center justify-between text-xs">
                      <label className="flex items-center gap-2 cursor-pointer text-neutral-300">
                        <input
                          type="checkbox"
                          checked={isSplitPayment}
                          onChange={(e) => setIsSplitPayment(e.target.checked)}
                          className="rounded-none border-[#253257] bg-[#1a2342] text-white"
                        />
                        <span>Dividir fechamento total em duas formas (ex: PIX + Cartão)</span>
                      </label>
                    </div>

                    {/* Payment Methods */}
                    {!isSplitPayment ? (
                      <div className="space-y-4">
                        <span className="text-xs uppercase tracking-wider font-semibold text-neutral-300 block">
                          1. Escolha a Forma de Pagamento:
                        </span>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                          {[
                            { key: 'pix', label: 'PIX Instantâneo' },
                            { key: 'cartao_credito', label: 'Cartão Crédito' },
                            { key: 'cartao_debito', label: 'Cartão Débito' },
                            { key: 'dinheiro', label: 'Dinheiro Espécie' },
                            { key: 'fiado', label: 'Fiado / Permuta' },
                          ].map((m) => (
                            <button
                              key={m.key}
                              type="button"
                              onClick={() => setPaymentMethod(m.key as PaymentMethod)}
                              className={`p-3 border text-center transition-colors cursor-pointer rounded ${
                                paymentMethod === m.key
                                  ? 'bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold border-[#ff5a1f]'
                                  : 'bg-[#1a2342] text-neutral-300 border-[#253257] hover:border-neutral-500'
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>

                        {/* Valor a pagar agora (permite pagamento parcial para dividir entre pessoas) */}
                        <div className="p-4 bg-[#1a2342] border border-[#253257] rounded-lg space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-neutral-200 font-semibold uppercase tracking-wider text-[11px]">
                              2. Valor a Pagar Agora (Parcial ou Total):
                            </label>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPayAmountInput(remainingToPay.toFixed(2))}
                                className="px-2 py-0.5 text-[10px] bg-[#0c1122] border border-[#253257] text-orange-400 hover:text-white rounded cursor-pointer font-semibold"
                              >
                                Pagar Tudo ({formatPrice(remainingToPay)})
                              </button>
                              <button
                                type="button"
                                onClick={() => setPayAmountInput('')}
                                className="px-2 py-0.5 text-[10px] bg-[#0c1122] border border-[#253257] text-neutral-400 hover:text-white rounded cursor-pointer"
                              >
                                Limpar
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <span className="text-neutral-400 font-mono text-sm">R$</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              max={remainingToPay}
                              placeholder={remainingToPay.toFixed(2)}
                              value={payAmountInput}
                              onChange={(e) => setPayAmountInput(e.target.value)}
                              className="w-full bg-[#0c1122] border border-[#ff5a1f]/50 p-2.5 text-white font-mono text-lg font-bold rounded focus:outline-none focus:border-[#ff5a1f]"
                            />
                          </div>

                          {amountToPayNow < remainingToPay - 0.01 && (
                            <p className="text-[11px] text-amber-300">
                              Pagamento parcial: após receber {formatPrice(amountToPayNow)}, ainda restará{' '}
                              <strong className="font-mono">{formatPrice(remainingToPay - amountToPayNow)}</strong> na comanda.
                            </p>
                          )}
                        </div>

                        {/* If PIX is selected */}
                        {paymentMethod === 'pix' && (
                          <div className="p-4 bg-[#1a2342] border border-[#1f2945] space-y-2 text-center rounded-lg">
                            <p className="text-xs text-neutral-300 font-semibold">
                              Chave PIX Pompéia Drinkeria:
                            </p>
                            <p className="font-mono text-xs bg-[#0c1122] p-2 border border-[#253257] text-[#ff5a1f] font-bold select-all rounded">
                              pix@pompeiadrinkeria.com.br
                            </p>
                            <p className="text-[11px] text-neutral-300">
                              Valor a transferir agora: <strong className="text-white">{formatPrice(amountToPayNow)}</strong>
                            </p>
                          </div>
                        )}

                        {/* If Cash is selected - Change Calculator */}
                        {paymentMethod === 'dinheiro' && (
                          <div className="p-4 bg-[#1a2342] border border-[#1f2945] space-y-3 text-xs rounded-lg">
                            <div>
                              <label className="block text-neutral-300 font-medium mb-1">
                                Valor Entregue pelo Cliente em Dinheiro (para troco):
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                placeholder={`Ex: ${(Math.ceil(amountToPayNow / 10) * 10).toFixed(2)}`}
                                value={cashAmountReceived}
                                onChange={(e) => setCashAmountReceived(e.target.value)}
                                className="w-full bg-[#0c1122] border border-[#253257] p-2.5 text-white font-mono text-base focus:outline-none focus:border-[#ff5a1f]"
                              />
                            </div>

                            {cashChange > 0 && (
                              <div className="p-3 bg-[#0c1122] border border-[#253257] flex justify-between items-center text-sm font-bold">
                                <span className="text-neutral-300">TROCO A DEVOLVER:</span>
                                <span className="font-mono text-xl text-white">
                                  {formatPrice(cashChange)}
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      /* Split Payment Config */
                      <div className="p-4 bg-[#1a2342] border border-[#1f2945] space-y-4 text-xs rounded-lg">
                        <span className="font-bold text-white block">Divisão de Pagamento:</span>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-neutral-300 mb-1">Forma 1:</label>
                            <select
                              value={splitMethod1}
                              onChange={(e) => setSplitMethod1(e.target.value as PaymentMethod)}
                              className="w-full bg-[#0c1122] border border-[#253257] p-2 text-white"
                            >
                              <option value="pix">PIX</option>
                              <option value="dinheiro">Dinheiro</option>
                              <option value="cartao_debito">Cartão Débito</option>
                              <option value="cartao_credito">Cartão Crédito</option>
                              <option value="fiado">Fiado / Permuta</option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-neutral-300 mb-1">Valor da Forma 1 (R$):</label>
                            <input
                              type="number"
                              step="0.01"
                              value={splitAmount1}
                              onChange={(e) => setSplitAmount1(e.target.value)}
                              placeholder="0,00"
                              className="w-full bg-[#0c1122] border border-[#253257] p-2 text-white font-mono"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#1f2945]">
                          <div>
                            <label className="block text-neutral-300 mb-1">Forma 2 (Restante):</label>
                            <select
                              value={splitMethod2}
                              onChange={(e) => setSplitMethod2(e.target.value as PaymentMethod)}
                              className="w-full bg-[#0c1122] border border-[#253257] p-2 text-white"
                            >
                              <option value="cartao_credito">Cartão Crédito</option>
                              <option value="fiado">Fiado / Permuta</option>
                              <option value="cartao_debito">Cartão Débito</option>
                              <option value="pix">PIX</option>
                              <option value="dinheiro">Dinheiro</option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-neutral-300 mb-1">Valor Restante Calculado:</label>
                            <div className="p-2 bg-[#0c1122] border border-[#253257] text-white font-mono font-bold">
                              {formatPrice(
                                Math.max(
                                  0,
                                  remainingToPay -
                                    (parseFloat(splitAmount1.replace(',', '.')) || 0)
                                )
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Finish & Cancel Buttons */}
                    <div className="pt-2 space-y-2">
                      <button
                        onClick={handleConfirmComandaPayment}
                        className="w-full py-3 bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold uppercase tracking-wider text-xs hover:bg-[#ff723f] transition-colors cursor-pointer flex items-center justify-center gap-2 rounded-lg"
                      >
                        <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
                        <span>
                          {amountToPayNow < remainingToPay - 0.01 && !isSplitPayment
                            ? `Receber Parcial (${formatPrice(amountToPayNow)})`
                            : `Receber e Fechar (${formatPrice(isSplitPayment ? remainingToPay : amountToPayNow)})`}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setCancelReason('');
                          setIsCancelModalOpen(true);
                        }}
                        className="w-full py-2 border border-rose-500/40 bg-rose-950/30 hover:bg-rose-950/60 text-rose-300 text-[11px] font-semibold uppercase tracking-wider rounded-lg cursor-pointer transition-colors"
                      >
                        Cancelar Comanda (com Motivo)
                      </button>
                    </div>
                  </div>
              ) : (
                <div className="bg-[#13192f] border border-[#1f2945] p-12 text-center text-neutral-300">
                  <CreditCard className="w-8 h-8 mx-auto mb-2 text-neutral-400" />
                  <p className="text-xs font-semibold text-white">Selecione uma comanda</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

        {/* TAB 2: VENDA RÁPIDA DE BALCÃO */}
        {activeTab === 'balcao' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Products picker (7 cols) */}
            <div className="lg:col-span-7 bg-[#13192f] border border-[#1f2945] p-5 space-y-4">
              <div className="flex justify-between items-center">
                <h3 className="font-editorial text-lg font-bold text-white">
                  Venda de Balcão
                </h3>
              </div>

              <input
                type="text"
                placeholder="Buscar produto..."
                value={directSaleSearch}
                onChange={(e) => setDirectSaleSearch(e.target.value)}
                className="w-full bg-[#1a2342] border border-[#253257] p-2.5 text-xs text-white focus:outline-none focus:border-[#ff5a1f]"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[500px] overflow-y-auto pr-1">
                {products
                  .filter((p) =>
                    directSaleSearch.trim() === ''
                      ? true
                      : p.name.toLowerCase().includes(directSaleSearch.toLowerCase())
                  )
                  .map((prod) => (
                    <div
                      key={prod.id}
                      onClick={() => handleAddToCart(prod.id)}
                      className="p-3 border border-[#1f2945] bg-[#1a2342] hover:border-neutral-500 cursor-pointer flex justify-between items-center transition-colors text-xs"
                    >
                      <div>
                        <span className="font-semibold text-white block">{prod.name}</span>
                        <span className="text-[10px] text-neutral-300">
                          {CATEGORY_LABELS[prod.category]} · Estoque: {prod.stock}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="font-bold text-white block">{formatPrice(prod.price)}</span>
                        <span className="text-[10px] text-neutral-300 underline">+ Adicionar</span>
                      </div>
                    </div>
                  ))}
              </div>
            </div>

            {/* Direct Sale Cart & Checkout (5 cols) */}
            <div className="lg:col-span-5 bg-[#13192f] border border-[#1f2945] p-5 space-y-5">
              <div className="flex justify-between items-center border-b border-[#1f2945] pb-3">
                <h3 className="font-editorial text-lg font-bold text-white flex items-center gap-2">
                  <ShoppingBag className="w-5 h-5" />
                  <span>Carrinho de Balcão</span>
                </h3>
                {directSaleCart.length > 0 && (
                  <button
                    onClick={() => setDirectSaleCart([])}
                    className="text-[11px] text-neutral-300 hover:text-white underline cursor-pointer"
                  >
                    Esvaziar
                  </button>
                )}
              </div>

              {directSaleCart.length === 0 ? (
                <div className="py-12 text-center text-neutral-300 text-xs border border-dashed border-[#1f2945]">
                  Carrinho de balcão vazio. Selecione os produtos ao lado.
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="divide-y divide-neutral-800 border border-[#1f2945] max-h-48 overflow-y-auto">
                    {directSaleCart.map((item) => {
                      const prod = products.find((p) => p.id === item.productId);
                      if (!prod) return null;
                      return (
                        <div
                          key={item.productId}
                          className="p-2.5 flex items-center justify-between text-xs bg-[#1a2342]/50"
                        >
                          <div>
                            <span className="font-medium text-white block">{prod.name}</span>
                            <span className="text-[10px] text-neutral-300 font-mono">
                              {item.quantity}x {formatPrice(prod.price)}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => handleUpdateCartQty(item.productId, -1)}
                              className="w-6 h-6 border border-[#253257] bg-[#1a2342] text-white flex items-center justify-center hover:bg-[#202b50]"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="font-mono font-bold w-4 text-center">
                              {item.quantity}
                            </span>
                            <button
                              onClick={() => handleUpdateCartQty(item.productId, 1)}
                              className="w-6 h-6 border border-[#253257] bg-[#1a2342] text-white flex items-center justify-center hover:bg-[#202b50]"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Total */}
                  <div className="p-3 bg-[#1a2342] border border-[#1f2945] flex justify-between items-center text-sm font-bold">
                    <span>Total Balcão:</span>
                    <span className="font-mono text-lg">{formatPrice(directSaleTotal)}</span>
                  </div>

                  {/* Payment selector */}
                  <div className="space-y-2 text-xs">
                    <label className="block text-neutral-300 font-medium">Forma de Pagamento:</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {[
                        { key: 'pix', label: 'PIX' },
                        { key: 'dinheiro', label: 'Dinheiro' },
                        { key: 'cartao_debito', label: 'Débito' },
                        { key: 'cartao_credito', label: 'Crédito' },
                        { key: 'fiado', label: 'Fiado / Permuta' },
                      ].map((m) => (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => setDirectSalePaymentMethod(m.key as PaymentMethod)}
                          className={`py-2 px-2 border text-center cursor-pointer transition-colors ${
                            directSalePaymentMethod === m.key
                              ? 'bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold border-[#ff5a1f] font-bold'
                              : 'bg-[#1a2342] text-neutral-300 border-[#1f2945] hover:border-[#303f6b]'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Cash Change */}
                  {directSalePaymentMethod === 'dinheiro' && (
                    <div className="space-y-2 text-xs">
                      <label className="block text-neutral-300">Valor Recebido (R$):</label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="Ex: 50.00"
                        value={directSaleCashReceived}
                        onChange={(e) => setDirectSaleCashReceived(e.target.value)}
                        className="w-full bg-[#0c1122] border border-[#253257] p-2 text-white font-mono"
                      />
                      {parseFloat(directSaleCashReceived.replace(',', '.')) > directSaleTotal && (
                        <div className="p-2 bg-[#0c1122] border border-[#253257] flex justify-between font-bold">
                          <span>Troco:</span>
                          <span className="font-mono">
                            {formatPrice(
                              parseFloat(directSaleCashReceived.replace(',', '.')) -
                                directSaleTotal
                            )}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    onClick={handleFinishDirectSale}
                    className="w-full py-3 bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold font-bold uppercase tracking-wider text-xs hover:bg-neutral-200 transition-colors cursor-pointer"
                  >
                    Concluir Venda Balcão ({formatPrice(directSaleTotal)})
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: COMANDAS PAGAS DO DIA */}
        {activeTab === 'pagas_hoje' && (
          <div className="bg-[#13192f] border border-[#1f2945] p-5 sm:p-6 space-y-4 rounded-xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1f2945] pb-4">
              <div>
                <h3 className="font-editorial text-xl font-bold text-white">
                  Comandas Pagas Hoje
                </h3>
                <p className="text-xs text-neutral-400">
                  Comandas finalizadas como pagas no turno atual. Após encerrar o caixa, ficam salvas no Estoque de Comandas.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsHistoryModalOpen(true)}
                className="px-3.5 py-2 border border-[#253257] bg-[#1a2342] hover:bg-[#202b50] text-xs font-semibold text-white flex items-center gap-2 rounded cursor-pointer transition-colors"
              >
                <Clock className="w-4 h-4 text-[#ff5a1f]" />
                <span>Ir para Estoque de Comandas (Histórico)</span>
              </button>
            </div>

            {paidComandasToday.length === 0 ? (
              <div className="p-10 text-center text-neutral-400 text-xs border border-dashed border-[#1f2945] rounded-lg">
                Nenhuma comanda finalizada como paga hoje até o momento.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {paidComandasToday.map((cmd) => {
                  const sub = cmd.items.reduce((acc, i) => acc + i.unitPrice * i.quantity, 0);
                  const tot = cmd.totalPaid ?? (cmd.includeServiceCharge ? sub + (sub * cmd.serviceChargePercent) / 100 : sub);
                  const cust = getCustomerDisplayName(cmd);
                  return (
                    <div
                      key={cmd.id}
                      className="p-4 bg-[#10172e] border border-[#253257] rounded-lg space-y-3 flex flex-col justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 bg-[#0c1122] border border-[#253257] text-white rounded">
                            Comanda {cmd.number}
                          </span>
                          <span className="text-[10px] uppercase font-bold px-2 py-0.5 bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 rounded">
                            Paga
                          </span>
                        </div>
                        {cust && (
                          <p className="text-xs text-neutral-300">
                            Cliente: <strong className="text-white">{cust}</strong>
                          </p>
                        )}
                        <p className="text-[11px] text-neutral-400">
                          Fechada às {cmd.closedAt ? new Date(cmd.closedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '--:--'}
                          {cmd.paymentMethod ? ` · ${cmd.paymentMethod.replace('_', ' ').toUpperCase()}` : ''}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-[#1f2945] flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-base text-orange-400">
                          {formatPrice(tot)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setReceiptComanda(cmd)}
                          className="px-3 py-1.5 bg-[#1a2342] hover:bg-[#253257] border border-[#253257] text-xs font-semibold text-white flex items-center gap-1.5 rounded cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Ver Cupom</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: MOVIMENTAÇÕES & HISTÓRICO */}
        {activeTab === 'movimentacoes' && (
          <div className="bg-[#13192f] border border-[#1f2945] p-6 space-y-4">
            <h3 className="font-editorial text-xl font-bold text-white">
              Histórico de Entradas e Saídas do Caixa
            </h3>

            <div className="divide-y divide-neutral-800 border border-[#1f2945] max-h-[500px] overflow-y-auto">
              {transactions.length === 0 ? (
                <div className="p-8 text-center text-neutral-300 text-xs">
                  Nenhuma transação registrada até o momento.
                </div>
              ) : (
                transactions.map((tx) => (
                  <div key={tx.id} className="p-3.5 flex items-center justify-between text-xs hover:bg-[#1a2342]/50">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            tx.type === 'sangria'
                              ? 'bg-neutral-400'
                              : 'bg-white'
                          }`}
                        />
                        {tx.comandaNumber ? (
                          <span className="font-mono text-xs font-bold px-1.5 py-0.5 bg-[#0c1122] border border-[#253257] text-white rounded">
                            Comanda {tx.comandaNumber}
                          </span>
                        ) : null}
                        {tx.customerName && !/^mesa(\s*\d+)?$/i.test(tx.customerName) ? (
                          <span className="font-semibold text-white">
                            Cliente: <strong className="text-[#ff723f]">{tx.customerName}</strong>
                          </span>
                        ) : (
                          <span className="font-semibold text-white">
                            {tx.description.replace(/\s*\(\s*mesa\s*\d*\s*\)/gi, '').replace(/\s*\(\s*comanda\s*\d*\s*\)/gi, '')}
                          </span>
                        )}
                        <span className="text-[10px] text-neutral-300 uppercase font-mono px-1.5 py-0.2 border border-[#1f2945] bg-[#1a2342]">
                          {tx.paymentMethod}
                        </span>
                      </div>

                      <p className="text-[11px] text-neutral-300">
                        {new Date(tx.timestamp).toLocaleString('pt-BR')}
                      </p>

                      {tx.itemsSummary && (
                        <p className="text-[10px] text-neutral-300">
                          Itens: {tx.itemsSummary.map((i) => `${i.quantity}x ${i.name}`).join(', ')}
                        </p>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={`text-sm font-bold font-mono ${
                          tx.type === 'sangria' ? 'text-neutral-300' : 'text-white'
                        }`}
                      >
                        {tx.type === 'sangria' ? '-' : '+'} {formatPrice(tx.amount)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* TAB 4: ARQUIVO DE VIAS DO ESTABELECIMENTO (VALIDADE 30 DIAS) */}
        {activeTab === 'vias_arquivo' && (
          <div className="bg-[#13192f] border border-[#1f2945] p-5 sm:p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#1f2945] pb-4">
              <div>
                <h3 className="font-editorial text-xl font-bold text-white flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-white" />
                  <span>Arquivo de Vias do Estabelecimento (30 Dias)</span>
                </h3>
              </div>

              {/* Day / Date Selector & Search Controls */}
              <div className="flex flex-wrap items-center gap-2">
                {/* Date Quick Presets */}
                <div className="flex border border-[#1f2945] bg-[#1a2342] text-[11px]">
                  <button
                    type="button"
                    onClick={() => setReceiptsDateFilter('')}
                    className={`px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
                      !receiptsDateFilter
                        ? 'bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold font-bold'
                        : 'text-neutral-300 hover:text-white'
                    }`}
                  >
                    Todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setReceiptsDateFilter(new Date().toISOString().split('T')[0])}
                    className={`px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
                      receiptsDateFilter === new Date().toISOString().split('T')[0]
                        ? 'bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold font-bold'
                        : 'text-neutral-300 hover:text-white'
                    }`}
                  >
                    Hoje
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const y = new Date();
                      y.setDate(y.getDate() - 1);
                      setReceiptsDateFilter(y.toISOString().split('T')[0]);
                    }}
                    className={`px-2.5 py-1.5 font-medium transition-colors cursor-pointer ${
                      receiptsDateFilter ===
                      (() => {
                        const y = new Date();
                        y.setDate(y.getDate() - 1);
                        return y.toISOString().split('T')[0];
                      })()
                        ? 'bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold font-bold'
                        : 'text-neutral-300 hover:text-white'
                    }`}
                  >
                    Ontem
                  </button>
                </div>

                {/* Specific Calendar Date Picker */}
                <div className="flex items-center gap-1.5 bg-[#1a2342] border border-[#253257] px-2.5 py-1.5 text-xs text-white">
                  <Calendar className="w-3.5 h-3.5 text-neutral-300 shrink-0" />
                  <input
                    type="date"
                    value={receiptsDateFilter}
                    onChange={(e) => setReceiptsDateFilter(e.target.value)}
                    className="bg-transparent text-white text-xs focus:outline-none [color-scheme:dark] cursor-pointer"
                    title="Filtrar por dia específico"
                  />
                  {receiptsDateFilter && (
                    <button
                      type="button"
                      onClick={() => setReceiptsDateFilter('')}
                      className="text-neutral-300 hover:text-white p-0.5 cursor-pointer"
                      title="Limpar filtro de data"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Text Search Box */}
                <div className="relative w-full sm:w-60">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Buscar comanda, mesa, cliente..."
                    value={receiptsSearch}
                    onChange={(e) => setReceiptsSearch(e.target.value)}
                    className="w-full bg-[#1a2342] border border-[#253257] pl-8 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-[#ff5a1f]"
                  />
                </div>
              </div>
            </div>

            {/* Filter Summary Banner */}
            <div className="flex items-center justify-between text-[11px] text-neutral-300 bg-[#1a2342]/50 p-2.5 border border-[#1f2945]">
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-white" />
                <span>
                  {receiptsDateFilter ? (
                    <>
                      Exibindo vias do dia <strong className="text-white">{new Date(receiptsDateFilter + 'T00:00:00').toLocaleDateString('pt-BR')}</strong>
                    </>
                  ) : (
                    'Exibindo todas as vias dos últimos 30 dias'
                  )}
                  {receiptsSearch && <> correspondentes a &quot;<strong className="text-white">{receiptsSearch}</strong>&quot;</>}
                </span>
              </span>

              <span className="font-mono text-white font-semibold">
                {filteredArchiveReceipts.length} {filteredArchiveReceipts.length === 1 ? 'via' : 'vias'} · Total: {formatPrice(filteredArchiveTotal)}
              </span>
            </div>

            {filteredArchiveReceipts.length === 0 ? (
              <div className="p-12 text-center text-neutral-300 border border-[#1f2945] space-y-2">
                <FileText className="w-8 h-8 mx-auto text-neutral-600 mb-2" />
                <p className="text-xs text-white font-medium">Nenhuma via arquivada</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredArchiveReceipts.map((rec) => {
                  const daysRemaining = Math.max(
                    0,
                    Math.ceil((new Date(rec.expiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
                  );

                  return (
                    <div
                      key={rec.id}
                      className="p-4 bg-[#1a2342]/70 border border-[#1f2945] hover:border-[#253257] transition-colors space-y-3"
                    >
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            {rec.comandaNumber > 0 ? (
                              <span className="font-mono text-xs font-bold px-1.5 py-0.5 bg-[#0c1122] border border-[#253257] text-white rounded">
                                Comanda {rec.comandaNumber}
                              </span>
                            ) : null}
                            {rec.customerName && !/^mesa(\s*\d+)?$/i.test(rec.customerName) && (
                              <span className="font-semibold text-white text-xs">
                                Cliente: <strong className="text-[#ff723f]">{rec.customerName}</strong>
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-neutral-400 font-mono mt-0.5">
                            {new Date(rec.createdAt).toLocaleString('pt-BR')}
                          </p>
                        </div>

                        <div className="text-right">
                          <span className="text-base font-bold font-mono text-white block">
                            {formatPrice(rec.totalAmount)}
                          </span>
                          <span className="text-[10px] text-neutral-300 uppercase font-mono px-1.5 py-0.5 border border-[#1f2945] bg-[#0c1122] block mt-0.5">
                            {rec.paymentMethod}
                          </span>
                        </div>
                      </div>

                      {/* Items preview */}
                      <div className="text-[11px] text-neutral-300 line-clamp-2 bg-[#0c1122]/40 p-2 border border-[#1f2945]/80">
                        {rec.items.map((i) => `${i.quantity}x ${i.name}`).join(' · ')}
                      </div>

                      {/* Footer & Actions */}
                      <div className="pt-2 border-t border-[#1f2945] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5 text-[10px] text-neutral-300">
                          <Clock className="w-3 h-3 text-white" />
                          <span>Válido por mais <strong className="text-white">{daysRemaining} dias</strong></span>
                          <span className="text-neutral-600">· {rec.authCode}</span>
                        </div>

                        <div className="flex items-center gap-1.5 w-full sm:w-auto">
                          <button
                            type="button"
                            onClick={() => {
                              setArchiveReceiptMode('cliente');
                              setArchiveReceiptToView(rec);
                            }}
                            className="flex-1 sm:flex-initial px-2.5 py-1.5 border border-[#253257] hover:border-neutral-500 bg-[#1a2342] text-white text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                            title="Reimprimir Via do Cliente"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Via Cliente</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setArchiveReceiptMode('estabelecimento');
                              setArchiveReceiptToView(rec);
                            }}
                            className="flex-1 sm:flex-initial px-2.5 py-1.5 bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold hover:bg-neutral-200 text-[11px] font-bold uppercase flex items-center justify-center gap-1 cursor-pointer"
                            title="Imprimir Via do Estabelecimento"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            <span>Via do Bar</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 5: FECHAMENTO DO DIA */}
        {activeTab === 'fechamento' && (
          <div className="max-w-2xl mx-auto bg-[#13192f] border border-[#1f2945] p-6 sm:p-8 space-y-6">
            <div className="text-center pb-4 border-b border-[#1f2945] space-y-1">
              <h2 className="font-brand text-2xl font-bold tracking-widest text-white">
                POMPÉIA DRINKERIA
              </h2>
              <p className="text-xs uppercase tracking-widest text-neutral-300">
                Relatório de Fechamento de Caixa
              </p>
              <p className="text-[11px] text-neutral-300">
                Data do turno: {new Date().toLocaleDateString('pt-BR')}
              </p>
            </div>

            {pendingComandas.length > 0 && (
              <div className="p-4 bg-rose-950/40 border border-rose-800 rounded-lg text-rose-200 text-xs space-y-2">
                <div className="flex items-center gap-2 font-bold text-rose-300">
                  <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
                  <span>Pendência: Existem {pendingComandas.length} comanda(s) com saldo pendente!</span>
                </div>
                <p className="text-[11px]">
                  O caixa não pode ser encerrado enquanto houver comandas em atendimento. Receba os pagamentos ou cancele as comandas antes de concluir:
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {pendingComandas.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedComandaToPay(c);
                        setActiveTab('comandas');
                      }}
                      className="px-2 py-0.5 bg-rose-900/60 hover:bg-rose-900 border border-rose-700 font-mono text-[10px] rounded cursor-pointer transition-colors"
                    >
                      Comanda {c.number}{c.customerName ? ` (${c.customerName})` : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="p-3.5 bg-[#10172e] border border-[#253257] rounded-lg flex items-center justify-between text-xs gap-3">
              <div className="space-y-0.5">
                <label htmlFor="toggle-clear-view" className="font-semibold text-white block cursor-pointer">
                  Limpar visualização das comandas ao fechar o caixa
                </label>
                <p className="text-[10px] text-neutral-400">
                  Ao abrir um novo caixa, a aba principal de comandas inicia limpa. Todos os registros permanecem preservados no Histórico.
                </p>
              </div>
              <input
                id="toggle-clear-view"
                type="checkbox"
                checked={clearComandasOnCashClose}
                onChange={(e) => setClearComandasOnCashClose(e.target.checked)}
                className="w-4 h-4 text-orange-500 rounded bg-[#1a2342] border-[#253257] focus:ring-orange-500 cursor-pointer shrink-0"
              />
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between py-1.5 border-b border-[#1f2945]">
                <span className="text-neutral-300">Fundo de Abertura:</span>
                <span className="font-mono text-white">{formatPrice(cashRegister.initialCash)}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#1f2945]">
                <span className="text-neutral-300">Total Vendas em PIX:</span>
                <span className="font-mono text-white">{formatPrice(cashRegister.byPaymentMethod.pix)}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#1f2945]">
                <span className="text-neutral-300">Total Vendas em Cartão Débito:</span>
                <span className="font-mono text-white">{formatPrice(cashRegister.byPaymentMethod.cartao_debito)}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#1f2945]">
                <span className="text-neutral-300">Total Vendas em Cartão Crédito:</span>
                <span className="font-mono text-white">{formatPrice(cashRegister.byPaymentMethod.cartao_credito)}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#1f2945]">
                <span className="text-neutral-300">Total Vendas em Dinheiro:</span>
                <span className="font-mono text-white">{formatPrice(cashRegister.byPaymentMethod.dinheiro)}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-[#1f2945]">
                <span className="text-neutral-300">Total em Fiado / Permuta:</span>
                <span className="font-mono text-amber-300">{formatPrice(cashRegister.byPaymentMethod.fiado || 0)}</span>
              </div>
              {cashRegister.totalServiceCharge > 0 && (
                <div className="flex justify-between py-1.5 border-b border-[#1f2945]">
                  <span className="text-neutral-300">Taxa de Serviço Histórica (10%):</span>
                  <span className="font-mono text-white">{formatPrice(cashRegister.totalServiceCharge)}</span>
                </div>
              )}

              <div className="flex justify-between py-3 border-t-2 border-[#253257] text-sm font-bold text-white">
                <span>FATURAMENTO TOTAL DO TURNO:</span>
                <span className="font-mono text-lg text-orange-400">{formatPrice(cashRegister.totalRevenue)}</span>
              </div>

              <div className="p-3 bg-[#1a2342] border border-[#1f2945] flex justify-between font-bold rounded-lg">
                <span className="text-neutral-300">Saldo Físico em Espécie na Gaveta:</span>
                <span className="font-mono text-white">{formatPrice(cashRegister.currentCashBalance)}</span>
              </div>
            </div>

            <div className="pt-4 flex gap-3">
              <button
                onClick={handlePrintCloseShift}
                className="w-1/2 py-3 border border-[#253257] bg-[#1a2342] hover:bg-[#202b50] text-xs font-semibold text-white flex items-center justify-center gap-2 rounded cursor-pointer transition-colors"
                title="Imprimir comprovante de fechamento na impressora térmica POS-80"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir Relatório</span>
              </button>

              <button
                onClick={() => {
                  if (pendingComandas.length > 0) {
                    alert(
                      `Não é possível encerrar o caixa: existem ${pendingComandas.length} comanda(s) ainda abertas com saldo pendente. Receba o pagamento ou cancele as comandas antes de fechar.`
                    );
                    return;
                  }
                  if (confirm('Deseja fechar o caixa do turno atual?')) {
                    try {
                      closeCashRegister();
                      alert('Caixa encerrado com sucesso!');
                    } catch (err: any) {
                      alert(err.message || 'Erro ao fechar caixa');
                    }
                  }
                }}
                disabled={pendingComandas.length > 0}
                className={`w-1/2 py-3 text-xs font-bold uppercase tracking-wider rounded transition-colors ${
                  pendingComandas.length > 0
                    ? 'bg-neutral-800 text-neutral-500 border border-neutral-700 cursor-not-allowed'
                    : 'bg-[#ff5a1f] hover:bg-[#ff723f] text-white shadow-md shadow-[#ff5a1f]/30 cursor-pointer'
                }`}
              >
                Encerrar Turno de Caixa
              </button>
            </div>

            {/* Cupom Térmico 80mm de Fechamento do Caixa para POS-80 */}
            <div
              id="thermal-cash-report"
              className="thermal-print-area hidden space-y-3 font-mono text-xs text-black bg-white p-2"
            >
              <div className="text-center pb-2 border-b border-dashed border-black space-y-1">
                <h2 className="font-bold text-base tracking-widest">POMPÉIA DRINKERIA</h2>
                <p className="text-[10px] uppercase font-bold">FECHAMENTO DE CAIXA</p>
                <p className="text-[9px]">
                  Emissão: {new Date().toLocaleDateString('pt-BR')} às {new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                </p>
                <p className="text-[9px]">Sessão: {cashRegister.sessionId || 'Turno Atual'}</p>
                <p className="text-[9px]">Operador: {cashRegister.openedBy || 'Operador do Caixa'}</p>
              </div>

              <div className="py-2 border-b border-dashed border-black space-y-1 text-xs">
                <div className="flex justify-between">
                  <span>Fundo Abertura:</span>
                  <span className="font-bold">{formatPrice(cashRegister.initialCash)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Vendas PIX:</span>
                  <span>{formatPrice(cashRegister.byPaymentMethod.pix)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Vendas Débito:</span>
                  <span>{formatPrice(cashRegister.byPaymentMethod.cartao_debito)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Vendas Crédito:</span>
                  <span>{formatPrice(cashRegister.byPaymentMethod.cartao_credito)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Vendas Dinheiro:</span>
                  <span>{formatPrice(cashRegister.byPaymentMethod.dinheiro)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Fiado / Permuta:</span>
                  <span>{formatPrice(cashRegister.byPaymentMethod.fiado || 0)}</span>
                </div>
                {cashRegister.totalServiceCharge > 0 && (
                  <div className="flex justify-between">
                    <span>Taxa de Serviço (10%):</span>
                    <span>{formatPrice(cashRegister.totalServiceCharge)}</span>
                  </div>
                )}
              </div>

              <div className="py-2 border-b border-dashed border-black space-y-1 text-xs">
                <div className="flex justify-between font-bold text-sm">
                  <span>FATURAMENTO TURNO:</span>
                  <span>{formatPrice(cashRegister.totalRevenue)}</span>
                </div>
                <div className="flex justify-between font-bold">
                  <span>SALDO EM GAVETA:</span>
                  <span>{formatPrice(cashRegister.currentCashBalance)}</span>
                </div>
              </div>

              <div className="pt-4 pb-2 space-y-3 text-center">
                <div className="pt-6 border-b border-black max-w-[200px] mx-auto" />
                <p className="text-[9px] uppercase">Assinatura do Operador</p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal: Sangria ou Suprimento */}
      {isMovementModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#0c1122]/85 backdrop-blur-sm flex items-start sm:items-center justify-center p-2.5 sm:p-4 overflow-y-auto overflow-x-hidden pt-4 sm:pt-6 pb-6">
          <div className="relative bg-[#13192f] border border-[#253257] w-full max-w-md max-h-[92dvh] overflow-y-auto overflow-x-hidden p-4 sm:p-6 space-y-4 rounded-xl shadow-2xl my-auto box-border text-white">
            <div className="flex justify-between items-center border-b border-[#1f2945] pb-3">
              <h3 className="font-editorial text-xl font-bold">Movimentação de Caixa</h3>
              <button
                onClick={() => setIsMovementModalOpen(false)}
                className="text-neutral-300 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCashMovement} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMovementType('sangria')}
                  className={`p-2.5 border text-center cursor-pointer transition-colors ${
                    movementType === 'sangria'
                      ? 'bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold border-[#ff5a1f] font-bold'
                      : 'bg-[#1a2342] text-neutral-300 border-[#253257]'
                  }`}
                >
                  Sangria (Retirada)
                </button>
                <button
                  type="button"
                  onClick={() => setMovementType('suprimento')}
                  className={`p-2.5 border text-center cursor-pointer transition-colors ${
                    movementType === 'suprimento'
                      ? 'bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold border-[#ff5a1f] font-bold'
                      : 'bg-[#1a2342] text-neutral-300 border-[#253257]'
                  }`}
                >
                  Suprimento (Entrada)
                </button>
              </div>

              <div>
                <label className="block text-neutral-300 font-semibold mb-1">
                  Valor em Dinheiro (R$) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="Ex: 100.00"
                  value={movementAmount}
                  onChange={(e) => setMovementAmount(e.target.value)}
                  className="w-full bg-[#1a2342] border border-[#253257] p-2.5 text-white font-mono focus:outline-none focus:border-[#ff5a1f]"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-neutral-300 font-semibold mb-1">
                  Motivo / Descrição *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Pagamento fornecedor de gelo, reforço de moedas"
                  value={movementDesc}
                  onChange={(e) => setMovementDesc(e.target.value)}
                  className="w-full bg-[#1a2342] border border-[#253257] p-2.5 text-white focus:outline-none focus:border-[#ff5a1f]"
                />
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setIsMovementModalOpen(false)}
                  className="w-1/2 py-2.5 border border-[#253257] text-neutral-300 hover:bg-[#1a2342]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="w-1/2 py-2.5 bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold font-semibold uppercase tracking-wider hover:bg-neutral-200"
                >
                  Confirmar Registro
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Final Receipt Modal after payment */}
      {receiptComanda && (
        <ReceiptModal
          comanda={receiptComanda}
          initialType="cliente"
          onClose={() => setReceiptComanda(null)}
        />
      )}

      {/* Archive Receipt Modal */}
      {receiptFromArchive && (
        <ReceiptModal
          comanda={receiptFromArchive}
          initialType={archiveReceiptMode}
          onClose={() => setArchiveReceiptToView(null)}
        />
      )}

      {/* Modal: Cancelar Comanda com Motivo */}
      {isCancelModalOpen && activeSelectedComanda && (
        <div className="fixed inset-0 z-50 bg-[#0c1122]/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#13192f] border border-rose-500/40 w-full max-w-md p-5 sm:p-6 space-y-4 rounded-xl shadow-2xl text-white">
            <div className="flex justify-between items-center border-b border-[#1f2945] pb-3">
              <h3 className="font-editorial text-lg font-bold text-rose-400">
                Cancelar Comanda {activeSelectedComanda.number}
              </h3>
              <button
                type="button"
                onClick={() => setIsCancelModalOpen(false)}
                className="text-neutral-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmCancellationInCaixa} className="space-y-4 text-xs">
              <div>
                <label className="block text-neutral-300 font-semibold mb-1.5">
                  Motivo do Cancelamento *
                </label>
                <textarea
                  rows={3}
                  required
                  placeholder="Descreva o motivo do cancelamento (ex: cliente desistiu, lançamento duplicado)..."
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="w-full bg-[#0c1122] border border-[#253257] p-2.5 text-white rounded focus:outline-none focus:border-rose-400"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsCancelModalOpen(false)}
                  className="w-1/2 py-2.5 border border-[#253257] text-neutral-300 hover:bg-[#1a2342] rounded cursor-pointer"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  className="w-1/2 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold uppercase tracking-wider rounded cursor-pointer"
                >
                  Confirmar Cancelamento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Comandas History Modal */}
      <ComandasHistoryModal
        isOpen={isHistoryModalOpen}
        onClose={() => setIsHistoryModalOpen(false)}
      />
    </div>
  );
};
