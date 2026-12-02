import React, { useState, useMemo, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { Comanda, ComandaStatus, Product } from '../../types';
import { CATEGORY_LABELS } from '../../data/initialData';
import { ReceiptModal } from '../Common/ReceiptModal';
import { ComandasHistoryModal } from './ComandasHistoryModal';
import {
  Plus,
  Search,
  CheckCircle2,
  Clock,
  Wine,
  Trash2,
  FileText,
  CreditCard,
  X,
  Printer,
  ChevronRight,
  Filter,
  DollarSign,
  AlertTriangle,
  Minus,
  ArrowLeft,
  ListFilter,
  ArrowRightLeft,
} from 'lucide-react';

export const ComandasView: React.FC = () => {
  const {
    comandas,
    products,
    openComanda,
    addItemToComanda,
    removeItemFromComanda,
    transferItemBetweenComandas,
    updateComandaStatus,
    cancelComanda,
    clearComandasOnCashClose,
    cashRegister,
    currentUser,
    selectedComandaId,
    setSelectedComandaId,
    setActiveView,
  } = useApp();

  // Filters & Search
  const [statusFilter, setStatusFilter] = useState<'all' | 'aberta' | 'fechando' | 'paga' | 'cancelada'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Modals
  const [isNewComandaModalOpen, setIsNewComandaModalOpen] = useState<boolean>(false);
  const [isAddItemModalOpen, setIsAddItemModalOpen] = useState<boolean>(false);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState<boolean>(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState<boolean>(false);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState<boolean>(false);
  const [cancelReason, setCancelReason] = useState<string>('');

  // Transfer item modal state
  const [transferItemData, setTransferItemData] = useState<{
    sourceComandaId: string;
    itemId: string;
    productName: string;
    maxQty: number;
  } | null>(null);
  const [transferTargetComandaId, setTransferTargetComandaId] = useState<string>('');
  const [transferQuantity, setTransferQuantity] = useState<number>(1);

  // New comanda form state (1 to 100 selector)
  const [selectedNumber, setSelectedNumber] = useState<number>(1);
  const [newCustomerName, setNewCustomerName] = useState<string>('');
  const [newNotes, setNewNotes] = useState<string>('');

  // Add Item to comanda state
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [itemQuantity, setItemQuantity] = useState<number>(1);
  const [itemNotes, setItemNotes] = useState<string>('');
  const [itemCategoryFilter, setItemCategoryFilter] = useState<string>('all');
  const [itemSearchQuery, setItemSearchQuery] = useState<string>('');

  // Format currency safely
  const formatPrice = (val: number | string | undefined | null) => {
    if (val === undefined || val === null) return 'R$ 0,00';
    const num = typeof val === 'number' ? val : parseFloat(String(val).replace(',', '.')) || 0;
    return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  };

  // Mobile navigation & scroll reference
  const detailPanelRef = useRef<HTMLDivElement>(null);
  const [mobileTab, setMobileTab] = useState<'list' | 'detail'>('list');

  const handleSelectComanda = (cmdId: string) => {
    setSelectedComandaId(cmdId);
    setMobileTab('detail');
    setTimeout(() => {
      detailPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  // Garante que "Mesa" NUNCA seja exibido como nome de cliente
  const getCustomerDisplayName = (cmd?: Comanda | null) => {
    if (!cmd || !cmd.customerName) return null;
    const name = cmd.customerName.trim();
    if (!name || /^mesa(\s*\d+)?$/i.test(name)) return null;
    return name;
  };

  // Active numbers set (currently open or closing comandas)
  const activeNumbers = useMemo(() => {
    return new Set(
      comandas
        .filter((c) => c.status === 'aberta' || c.status === 'fechando')
        .map((c) => c.number)
    );
  }, [comandas]);

  // First available number
  const firstAvailableNumber = useMemo(() => {
    for (let i = 1; i <= 100; i++) {
      if (!activeNumbers.has(i)) return i;
    }
    return 1;
  }, [activeNumbers]);

  // Filtered comandas (with option: Limpar visualização das comandas ao fechar o caixa)
  const filteredComandas = useMemo(() => {
    const todayLocal = new Date().toLocaleDateString('pt-BR');
    return comandas.filter((c) => {
      // Regra: Comandas pagas ou canceladas de hoje / sessão atual aparecem na aba; turnos anteriores ficam no Histórico
      if (clearComandasOnCashClose) {
        const isCurrentSession =
          c.cashRegisterSessionId &&
          cashRegister.sessionId &&
          c.cashRegisterSessionId === cashRegister.sessionId;
        const refDate = c.closedAt || c.openedAt;
        const isToday = refDate ? new Date(refDate).toLocaleDateString('pt-BR') === todayLocal : false;
        const isPending = c.status === 'aberta' || c.status === 'fechando';
        if (!isCurrentSession && !isToday && !isPending) {
          return false;
        }
      }

      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        const matchesNumber = c.number.toString().includes(q);
        const matchesIdent = c.identifier.toLowerCase().includes(q);
        const matchesCust = c.customerName?.toLowerCase().includes(q) || false;
        return matchesNumber || matchesIdent || matchesCust;
      }
      return true;
    });
  }, [comandas, statusFilter, searchQuery, clearComandasOnCashClose, cashRegister.sessionId]);

  // Selected comanda
  const activeComanda = useMemo(() => {
    if (!selectedComandaId) {
      return (
        filteredComandas.find((c) => c.status === 'aberta' || c.status === 'fechando') ||
        filteredComandas[0] ||
        comandas[0] ||
        null
      );
    }
    return comandas.find((c) => c.id === selectedComandaId) || null;
  }, [comandas, filteredComandas, selectedComandaId]);

  // Totals of active comanda (Requirement 2: no 10% fee for active comandas)
  const subtotal = activeComanda
    ? activeComanda.items.reduce((acc, i) => acc + i.unitPrice * i.quantity, 0)
    : 0;
  const serviceAmount =
    activeComanda && activeComanda.includeServiceCharge
      ? (subtotal * activeComanda.serviceChargePercent) / 100
      : 0;
  const totalAmount = subtotal + serviceAmount;

  // Filtered products for item launcher
  const filteredProductsToLaunch = useMemo(() => {
    return products.filter((p) => {
      if (itemCategoryFilter !== 'all' && p.category !== itemCategoryFilter) return false;
      if (itemSearchQuery.trim() !== '') {
        const q = itemSearchQuery.toLowerCase();
        return p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
      }
      return true;
    });
  }, [products, itemCategoryFilter, itemSearchQuery]);

  // Handle open comanda (1 to 100 selector)
  const handleCreateComanda = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNumber || selectedNumber < 1 || selectedNumber > 100) {
      alert('Selecione um número de comanda válido entre 1 e 100.');
      return;
    }
    if (activeNumbers.has(selectedNumber)) {
      alert(`A Comanda ${selectedNumber} já está ativa no momento. Escolha outro número disponível.`);
      return;
    }

    const identifier = newCustomerName.trim() || `Comanda ${selectedNumber}`;
    try {
      const created = openComanda(
        selectedNumber,
        identifier,
        newCustomerName.trim() || undefined,
        newNotes.trim() || undefined
      );
      setNewCustomerName('');
      setNewNotes('');
      setIsNewComandaModalOpen(false);
      setSelectedComandaId(created.id);
      setMobileTab('detail');
      setTimeout(() => {
        detailPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    } catch (err: any) {
      alert(err.message || 'Erro ao abrir comanda');
    }
  };

  // Handle submit item to comanda
  const handleLaunchItem = () => {
    if (!activeComanda || !selectedProductId || itemQuantity <= 0) return;
    if (activeComanda.status === 'cancelada' || activeComanda.status === 'paga') {
      alert('Não é possível adicionar itens a uma comanda encerrada ou cancelada.');
      return;
    }

    addItemToComanda(activeComanda.id, selectedProductId, itemQuantity, itemNotes);
    setSelectedProductId('');
    setItemQuantity(1);
    setItemNotes('');
    setIsAddItemModalOpen(false);
  };

  // Handle cancellation with mandatory reason
  const handleConfirmCancellation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeComanda) return;
    if (!cancelReason.trim()) {
      alert('O motivo do cancelamento é obrigatório.');
      return;
    }

    const userName = currentUser?.name || 'Administrador';
    cancelComanda(activeComanda.id, cancelReason.trim(), userName);
    setCancelReason('');
    setIsCancelModalOpen(false);
  };

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#0c1122] text-white p-4 sm:p-6 lg:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Top Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1f2945] pb-4">
          <div className="flex items-center gap-3">
            <h1 className="font-editorial text-2xl font-bold text-white">
              Comandas
            </h1>
            {clearComandasOnCashClose && (
              <span className="text-[10px] bg-orange-500/10 text-orange-400 border border-orange-500/30 px-2 py-0.5 rounded">
                Visualização por Caixa Atual
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsHistoryModalOpen(true)}
              className="px-3 py-2 border border-[#253257] bg-[#1a2342] hover:bg-[#202b50] text-xs font-semibold text-white flex items-center gap-1.5 rounded cursor-pointer transition-colors"
              title="Consultar histórico geral de todas as comandas e caixas passados"
            >
              <Clock className="w-4 h-4 text-orange-400" />
              <span>Histórico de Comandas</span>
            </button>

            <button
              onClick={() => {
                setSelectedNumber(firstAvailableNumber);
                setIsNewComandaModalOpen(true);
              }}
              className="px-3.5 py-2 bg-[#ff5a1f] hover:bg-[#ff723f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 rounded cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Comanda</span>
            </button>
          </div>
        </div>

        {/* Mobile View Switcher (Em telas mobile/tablet para alternar rapidamente entre a lista e a comanda aberta) */}
        <div className="lg:hidden flex items-center bg-[#13192f] border border-[#1f2945] p-1 rounded-xl shadow-sm">
          <button
            type="button"
            onClick={() => setMobileTab('list')}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer ${
              mobileTab === 'list'
                ? 'bg-[#ff5a1f] text-white font-bold shadow-md shadow-[#ff5a1f]/30'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            <ListFilter className="w-3.5 h-3.5" />
            <span>Lista de Comandas ({filteredComandas.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab('detail')}
            disabled={!activeComanda}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer ${
              mobileTab === 'detail'
                ? 'bg-[#ff5a1f] text-white font-bold shadow-md shadow-[#ff5a1f]/30'
                : 'text-neutral-400 hover:text-white'
            } ${!activeComanda ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{activeComanda ? `Comanda ${activeComanda.number} Aberta` : 'Detalhes'}</span>
          </button>
        </div>

        {/* Layout: Master List (Left) + Detail & Order Launcher (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: Comandas Grid / Selector (5 cols on lg) */}
          <div className={`space-y-4 lg:col-span-5 ${mobileTab === 'detail' ? 'hidden lg:block' : 'block'}`}>
            {/* Search & Status Filters */}
            <div className="space-y-3 bg-[#13192f] p-4 border border-[#1f2945] rounded-xl shadow-sm">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300" />
                <input
                  type="text"
                  placeholder="Buscar comanda ou cliente..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-[#1a2342] border border-[#253257] pl-9 pr-3 py-2 text-xs text-white placeholder-neutral-400 rounded focus:outline-none focus:border-[#ff5a1f]"
                />
              </div>

              {/* Status Segmented Buttons */}
              <div className="grid grid-cols-5 gap-1 text-[11px]">
                {(
                  [
                    { key: 'all', label: 'Todas' },
                    { key: 'aberta', label: 'Abertas' },
                    { key: 'fechando', label: 'Fechando' },
                    { key: 'paga', label: 'Pagas' },
                    { key: 'cancelada', label: 'Canceladas' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    onClick={() => setStatusFilter(tab.key)}
                    className={`py-1.5 px-1 border text-center transition-colors rounded cursor-pointer truncate ${
                      statusFilter === tab.key
                        ? 'bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold border-[#ff5a1f]'
                        : 'bg-[#1a2342] text-neutral-300 border-[#1f2945] hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* List of Comandas */}
            <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
              {filteredComandas.length === 0 ? (
                <div className="text-center py-12 border border-[#1f2945] p-6 bg-[#13192f] rounded-xl">
                  <FileText className="w-8 h-8 mx-auto text-neutral-300 mb-2 stroke-[1.2]" />
                  <p className="text-xs text-neutral-300">Nenhuma comanda encontrada neste filtro.</p>
                </div>
              ) : (
                filteredComandas.map((cmd) => {
                  const isSelected = activeComanda?.id === cmd.id;
                  const cmdSubtotal = cmd.items.reduce(
                    (acc, i) => acc + i.unitPrice * i.quantity,
                    0
                  );
                  const cmdTotal = cmd.status === 'paga' && cmd.includeServiceCharge
                    ? cmdSubtotal + (cmdSubtotal * cmd.serviceChargePercent) / 100
                    : cmdSubtotal;

                  return (
                    <div
                      key={cmd.id}
                      onClick={() => handleSelectComanda(cmd.id)}
                      className={`p-4 border transition-all rounded-lg cursor-pointer flex items-center justify-between gap-3 group ${
                        isSelected
                          ? 'bg-[#1a2342] border-[#ff5a1f] ring-1 ring-[#ff5a1f]/40 shadow-md shadow-[#ff5a1f]/10'
                          : 'bg-[#13192f] border-[#1f2945] hover:border-[#253257] hover:bg-[#161e38]'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold px-1.5 py-0.5 border border-[#253257] bg-[#0c1122] text-white rounded">
                            Comanda {cmd.number}
                          </span>
                          {getCustomerDisplayName(cmd) && (
                            <span className="font-semibold text-sm text-white truncate">
                              Cliente: <span className="text-[#ff723f]">{getCustomerDisplayName(cmd)}</span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 text-[11px] text-neutral-300">
                          <span>{cmd.items.length} itens</span>
                          <span>·</span>
                          <span className="capitalize">{cmd.status}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="text-right">
                          <span className="text-sm font-bold text-white block">
                            {formatPrice(cmdTotal)}
                          </span>
                          <span
                            className={`inline-block text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 mt-1 border rounded ${
                              cmd.status === 'aberta'
                                ? 'border-[#303f6b] bg-navy-900 text-white'
                                : cmd.status === 'fechando'
                                ? 'border-[#ff5a1f] bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold'
                                : cmd.status === 'cancelada'
                                ? 'border-rose-800 bg-rose-950/60 text-rose-300'
                                : 'border-emerald-800 bg-emerald-950/60 text-emerald-300'
                            }`}
                          >
                            {cmd.status === 'aberta'
                              ? 'Aberta'
                              : cmd.status === 'fechando'
                              ? 'Pediu Conta'
                              : cmd.status === 'cancelada'
                              ? 'Cancelada'
                              : 'Paga'}
                          </span>
                        </div>
                        <ChevronRight className="w-4 h-4 text-neutral-400 group-hover:text-white group-hover:translate-x-0.5 transition-all" />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* RIGHT: Active Comanda Detailed View (7 cols on lg) */}
          <div
            ref={detailPanelRef}
            className={`lg:col-span-7 ${mobileTab === 'list' ? 'hidden lg:block' : 'block'}`}
          >
            {/* Mobile Header: Voltar para Lista */}
            <div className="lg:hidden mb-3">
              <button
                type="button"
                onClick={() => setMobileTab('list')}
                className="w-full py-2.5 px-3.5 bg-[#13192f] hover:bg-[#1a2342] border border-[#253257] text-white rounded-xl text-xs font-bold flex items-center justify-between transition-colors shadow-sm cursor-pointer"
              >
                <div className="flex items-center gap-2 text-[#ff5a1f]">
                  <ArrowLeft className="w-4 h-4" />
                  <span>Voltar para Lista de Comandas</span>
                </div>
                <span className="text-[11px] font-mono text-neutral-400 font-normal">
                  {filteredComandas.length} disponíveis
                </span>
              </button>
            </div>

            {activeComanda ? (
              <div className="bg-[#13192f] border border-[#1f2945] p-5 sm:p-6 space-y-6 rounded-xl shadow-sm">
                {/* Header Info */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-[#1f2945]">
                  <div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-base font-bold px-2.5 py-1 border border-[#253257] bg-[#0c1122] text-white rounded">
                        Comanda {activeComanda.number}
                      </span>
                      {getCustomerDisplayName(activeComanda) && (
                        <h2 className="text-xl font-bold text-white">
                          Cliente: <span className="text-[#ff723f]">{getCustomerDisplayName(activeComanda)}</span>
                        </h2>
                      )}
                    </div>

                    {activeComanda.notes && (
                      <p className="text-xs text-neutral-300 italic mt-0.5">
                        Obs: {activeComanda.notes}
                      </p>
                    )}
                  </div>

                  {/* Status Toggle & State */}
                  <div className="flex items-center gap-2">
                    {activeComanda.status !== 'paga' && activeComanda.status !== 'cancelada' && (
                      <button
                        onClick={() =>
                          updateComandaStatus(
                            activeComanda.id,
                            activeComanda.status === 'fechando' ? 'aberta' : 'fechando'
                          )
                        }
                        className={`px-3 py-1.5 text-xs font-medium border rounded cursor-pointer transition-colors ${
                          activeComanda.status === 'fechando'
                            ? 'bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold border-[#ff5a1f]'
                            : 'bg-[#1a2342] text-neutral-300 border-[#253257] hover:border-neutral-500'
                        }`}
                      >
                        {activeComanda.status === 'fechando' ? 'Pediu Conta' : 'Pedir Conta'}
                      </button>
                    )}

                    {activeComanda.status === 'paga' && (
                      <span className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider bg-emerald-950 text-emerald-300 border border-emerald-800 rounded">
                        Paga
                      </span>
                    )}

                    {activeComanda.status === 'cancelada' && (
                      <span className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider bg-rose-950 text-rose-300 border border-rose-800 rounded">
                        Cancelada
                      </span>
                    )}
                  </div>
                </div>

                {/* Cancelled Alert Banner */}
                {activeComanda.status === 'cancelada' && (
                  <div className="p-3.5 bg-rose-950/40 border border-rose-800/80 rounded-lg text-rose-200 text-xs space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-rose-300">
                      <AlertTriangle className="w-4 h-4 text-rose-400" />
                      <span>Comanda Cancelada</span>
                    </div>
                    <p><strong>Motivo:</strong> {activeComanda.cancellationReason || 'Não informado'}</p>
                    <p className="text-[10px] text-rose-400/80">
                      Cancelada por: {activeComanda.cancelledBy || 'Administrador'} · {activeComanda.cancelledAt ? new Date(activeComanda.cancelledAt).toLocaleString('pt-BR') : ''}
                    </p>
                  </div>
                )}

                {/* Fast Action Buttons */}
                {activeComanda.status !== 'paga' && activeComanda.status !== 'cancelada' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => setIsAddItemModalOpen(true)}
                      className="px-3 py-1.5 bg-[#ff5a1f] hover:bg-[#ff723f] text-white shadow-md shadow-[#ff5a1f]/30 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 rounded cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Lançar Item</span>
                    </button>

                    <button
                      onClick={() => setIsReceiptModalOpen(true)}
                      className="px-3 py-1.5 border border-[#253257] bg-[#1a2342] hover:bg-[#202b50] text-xs font-semibold text-white flex items-center gap-1.5 rounded cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Conferência da Conta</span>
                    </button>

                    <button
                      onClick={() => {
                        setActiveView('caixa');
                      }}
                      className="px-3 py-1.5 border border-[#253257] bg-[#1a2342] hover:bg-[#202b50] text-xs font-semibold text-white flex items-center gap-1.5 rounded cursor-pointer"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Ir ao Caixa Fechar</span>
                    </button>

                    <button
                      onClick={() => {
                        setCancelReason('');
                        setIsCancelModalOpen(true);
                      }}
                      className="px-3 py-1.5 border border-rose-800 bg-rose-950/40 hover:bg-rose-900/60 text-xs font-semibold text-rose-300 flex items-center gap-1.5 rounded cursor-pointer"
                      title="Cancelar comanda com justificativa obrigatória"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                      <span>Cancelar Comanda</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => setIsReceiptModalOpen(true)}
                      className="px-3 py-1.5 bg-[#1a2342] border border-[#253257] text-white hover:bg-[#202b50] text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 rounded cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>Imprimir Conta / Recibo</span>
                    </button>
                  </div>
                )}

                {/* Items in the Comanda */}
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-300">
                    Itens ({activeComanda.items.length})
                  </h3>

                  {activeComanda.items.length === 0 ? (
                    <div className="text-center py-10 border border-dashed border-[#1f2945] bg-[#1a2342]/60 rounded-lg">
                      <Wine className="w-6 h-6 mx-auto text-neutral-300 mb-2 stroke-[1.2]" />
                      <p className="text-xs text-neutral-300">Comanda vazia</p>
                      {activeComanda.status !== 'cancelada' && activeComanda.status !== 'paga' && (
                        <button
                          onClick={() => setIsAddItemModalOpen(true)}
                          className="mt-2 text-xs text-orange-400 underline hover:text-orange-300 cursor-pointer"
                        >
                          Lançar item
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="divide-y divide-navy-800 border border-[#1f2945] rounded-lg overflow-hidden">
                      {activeComanda.items.map((item) => (
                        <div
                          key={item.id}
                          className="p-3 bg-[#1a2342]/50 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-white bg-[#0c1122] border border-[#253257] px-1.5 py-0.2 rounded">
                                {item.quantity}x
                              </span>
                              <span className="font-medium text-white text-sm">
                                {item.productName}
                              </span>
                            </div>

                            {item.notes && (
                              <p className="text-[11px] text-neutral-300 italic pl-6">
                                Obs: {item.notes}
                              </p>
                            )}

                            <span className="text-[10px] text-neutral-400 pl-6 block">
                              Lançado às {new Date(item.addedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                            <span className="font-bold text-white font-mono">
                              {formatPrice(item.unitPrice * item.quantity)}
                            </span>

                            {activeComanda.status !== 'paga' && activeComanda.status !== 'cancelada' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const otherOpen = comandas.find(
                                      (c) =>
                                        c.id !== activeComanda.id &&
                                        (c.status === 'aberta' || c.status === 'fechando')
                                    );
                                    setTransferItemData({
                                      sourceComandaId: activeComanda.id,
                                      itemId: item.id,
                                      productName: item.productName,
                                      maxQty: item.quantity,
                                    });
                                    setTransferTargetComandaId(otherOpen?.id || '');
                                    setTransferQuantity(1);
                                  }}
                                  className="px-2 py-1 text-[10px] font-semibold bg-[#1a2342] hover:bg-[#253257] border border-[#253257] text-sky-300 hover:text-white rounded flex items-center gap-1 cursor-pointer transition-colors"
                                  title="Transferir item para outra comanda"
                                >
                                  <ArrowRightLeft className="w-3 h-3" />
                                  <span className="hidden sm:inline">Transferir</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    if (confirm(`Cancelar o item "${item.quantity}x ${item.productName}" da Comanda ${activeComanda.number}?`)) {
                                      removeItemFromComanda(activeComanda.id, item.id);
                                    }
                                  }}
                                  className="px-2 py-1 text-[10px] font-semibold bg-rose-950/40 hover:bg-rose-900/60 border border-rose-500/40 text-rose-300 hover:text-white rounded flex items-center gap-1 cursor-pointer transition-colors"
                                  title="Cancelar item pedido errado"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span className="hidden sm:inline">Cancelar</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Financial Summary (Requirement 2: no 10% fee) */}
                <div className="p-3 bg-[#1a2342] border border-[#1f2945] rounded-lg space-y-2 text-xs">
                  <div className="flex justify-between text-neutral-300">
                    <span>Subtotal dos Itens:</span>
                    <span className="font-mono text-white">{formatPrice(subtotal)}</span>
                  </div>

                  {activeComanda.status === 'paga' && activeComanda.includeServiceCharge && serviceAmount > 0 && (
                    <div className="flex justify-between text-neutral-400 text-[11px]">
                      <span>Taxa de Serviço ({activeComanda.serviceChargePercent}%):</span>
                      <span className="font-mono">{formatPrice(serviceAmount)}</span>
                    </div>
                  )}

                  {(activeComanda.discountAmount || 0) > 0 && (
                    <div className="flex justify-between text-emerald-400 text-[11px]">
                      <span>Desconto aplicado:</span>
                      <span className="font-mono">-{formatPrice(activeComanda.discountAmount)}</span>
                    </div>
                  )}

                  {(activeComanda.paidSoFar || 0) > 0 && activeComanda.status !== 'paga' && (
                    <div className="flex justify-between text-emerald-400 text-[11px] font-semibold">
                      <span>Já Pago (Parcial):</span>
                      <span className="font-mono">-{formatPrice(activeComanda.paidSoFar)}</span>
                    </div>
                  )}

                  <div className="flex justify-between items-center text-sm sm:text-base font-bold text-white pt-2 border-t border-[#1f2945]">
                    <span>{(activeComanda.paidSoFar || 0) > 0 && activeComanda.status !== 'paga' ? 'RESTANTE A PAGAR:' : 'TOTAL:'}</span>
                    <span className="font-mono text-lg text-orange-400">
                      {formatPrice(
                        Math.max(
                          0,
                          (activeComanda.status === 'paga' && activeComanda.includeServiceCharge ? totalAmount : subtotal) -
                            (activeComanda.discountAmount || 0) -
                            (activeComanda.status !== 'paga' ? activeComanda.paidSoFar || 0 : 0)
                        )
                      )}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-[#13192f] border border-[#1f2945] p-12 text-center text-neutral-300 rounded-xl">
                <FileText className="w-10 h-10 mx-auto mb-3 stroke-[1.2] text-neutral-300" />
                <p className="text-sm font-semibold text-white">Selecione uma comanda</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal: Nova Comanda (1 to 100 selector) */}
      {isNewComandaModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#0c1122]/85 backdrop-blur-sm flex items-start sm:items-center justify-center p-2.5 sm:p-4 overflow-y-auto overflow-x-hidden pt-4 sm:pt-6 pb-6">
          <div className="relative w-full max-w-md bg-[#13192f] border border-[#253257] p-4 sm:p-6 space-y-4 sm:space-y-5 text-white max-h-[92dvh] overflow-y-auto overflow-x-hidden rounded-xl shadow-2xl my-auto box-border">
            <div className="flex justify-between items-center border-b border-[#1f2945] pb-3">
              <div>
                <h3 className="font-editorial text-xl font-bold">Abrir Nova Comanda</h3>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  Numeração padronizada de 1 a 100
                </p>
              </div>
              <button
                onClick={() => setIsNewComandaModalOpen(false)}
                className="text-neutral-400 hover:text-white p-1 rounded transition-colors"
                aria-label="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateComanda} className="space-y-4 text-xs">
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-neutral-300 font-semibold">
                    Número da Comanda (1 a 100) *
                  </label>
                  <span className="text-[10px] text-neutral-400">
                    {100 - activeNumbers.size} disponíveis
                  </span>
                </div>

                <select
                  required
                  value={selectedNumber}
                  onChange={(e) => setSelectedNumber(parseInt(e.target.value, 10))}
                  className="w-full bg-[#1a2342] border border-[#253257] p-2.5 rounded text-white text-xs font-mono font-bold focus:outline-none focus:border-[#ff5a1f]"
                >
                  {Array.from({ length: 100 }, (_, i) => i + 1).map((n) => {
                    const isInUse = activeNumbers.has(n);
                    return (
                      <option key={n} value={n} disabled={isInUse}>
                        Comanda {n} {isInUse ? '(Em Uso · Ocupada)' : '(Disponível)'}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-neutral-300 font-semibold mb-1">
                  Nome do Cliente (Opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Lucas & Mariana"
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                  className="w-full bg-[#1a2342] border border-[#253257] p-2.5 rounded text-white focus:outline-none focus:border-[#ff5a1f]"
                />
              </div>

              <div>
                <label className="block text-neutral-300 font-semibold mb-1">
                  Observações Iniciais
                </label>
                <input
                  type="text"
                  placeholder="Ex: Aniversário, prefere taças de cristal"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  className="w-full bg-[#1a2342] border border-[#253257] p-2.5 rounded text-white focus:outline-none focus:border-[#ff5a1f]"
                />
              </div>

              <div className="pt-3 flex gap-3">
                <button
                  type="button"
                  onClick={() => setIsNewComandaModalOpen(false)}
                  className="w-1/2 py-2.5 border border-[#253257] text-neutral-300 hover:bg-[#1a2342] rounded transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="w-1/2 py-2.5 bg-[#ff5a1f] hover:bg-[#ff723f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold uppercase tracking-wider rounded transition-colors cursor-pointer"
                >
                  Abrir Comanda {selectedNumber}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Cancelar Comanda (com motivo obrigatório) */}
      {isCancelModalOpen && activeComanda && (
        <div className="fixed inset-0 z-50 bg-[#0c1122]/85 backdrop-blur-sm flex items-start sm:items-center justify-center p-2.5 sm:p-4 overflow-y-auto overflow-x-hidden pt-4 sm:pt-6 pb-6">
          <div className="relative w-full max-w-md bg-[#13192f] border border-[#253257] p-4 sm:p-6 space-y-4 text-white rounded-xl shadow-2xl my-auto box-border">
            <div className="flex justify-between items-center border-b border-[#1f2945] pb-3">
              <h3 className="font-editorial text-xl font-bold text-rose-400 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5" />
                <span>Cancelar Comanda</span>
              </h3>
              <button
                onClick={() => setIsCancelModalOpen(false)}
                className="text-neutral-400 hover:text-white p-1 rounded transition-colors"
                aria-label="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmCancellation} className="space-y-4 text-xs">
              <div className="p-3 bg-navy-950 border border-navy-800 rounded space-y-1">
                <div className="flex justify-between font-mono font-bold text-white">
                  <span>Comanda {activeComanda.number}</span>
                  {activeComanda.customerName && <span>{activeComanda.customerName}</span>}
                </div>
                {activeComanda.customerName && (
                  <p className="text-neutral-300 text-[11px]">
                    Cliente: <strong className="text-white">{activeComanda.customerName}</strong>
                  </p>
                )}
                <p className="text-[10px] text-neutral-400">
                  {activeComanda.items.length} itens lançados ({formatPrice(subtotal)})
                </p>
              </div>

              <div>
                <label className="block text-neutral-200 font-semibold mb-1">
                  Motivo do Cancelamento *
                </label>
                <textarea
                  required
                  rows={3}
                  placeholder="Informe detalhadamente o motivo do cancelamento (obrigatório)..."
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="w-full bg-[#1a2342] border border-[#253257] p-2.5 rounded text-white focus:outline-none focus:border-rose-500"
                  autoFocus
                />
              </div>

              <p className="text-[10px] text-neutral-400">
                A comanda receberá o status <strong>Cancelada</strong> e ficará registrada permanentemente no histórico com data, hora e responsável. Não será contabilizada nas vendas concluídas.
              </p>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setIsCancelModalOpen(false)}
                  className="w-1/2 py-2.5 border border-[#253257] text-neutral-300 hover:bg-[#1a2342] rounded transition-colors cursor-pointer"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  className="w-1/2 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold uppercase tracking-wider rounded transition-colors cursor-pointer shadow-md shadow-rose-600/30"
                >
                  Confirmar Cancelamento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Lançar Item / Drink na Comanda */}
      {isAddItemModalOpen && activeComanda && (
        <div className="fixed inset-0 z-50 bg-[#0c1122]/90 backdrop-blur-sm flex items-start sm:items-center justify-center p-2.5 sm:p-4 overflow-y-auto overflow-x-hidden pt-4 sm:pt-6 pb-6">
          <div className="relative w-full max-w-2xl bg-[#13192f] border border-[#253257] p-4 sm:p-6 space-y-4 sm:space-y-5 text-white max-h-[92dvh] overflow-y-auto overflow-x-hidden rounded-xl shadow-2xl my-auto box-border flex flex-col">
            <div className="flex justify-between items-center border-b border-[#1f2945] pb-3">
              <div>
                <h3 className="font-editorial text-xl font-bold">Lançar Item no Pedido</h3>
                <p className="text-xs text-neutral-300">
                  Comanda {activeComanda.number}{activeComanda.customerName ? ` · ${activeComanda.customerName}` : ''}
                </p>
              </div>
              <button
                onClick={() => setIsAddItemModalOpen(false)}
                className="text-neutral-300 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Filter & Search Bar inside launcher */}
            <div className="space-y-2">
              <input
                type="text"
                placeholder="Buscar produto..."
                value={itemSearchQuery}
                onChange={(e) => setItemSearchQuery(e.target.value)}
                className="w-full bg-[#1a2342] border border-[#253257] p-2.5 text-xs text-white placeholder-neutral-400 rounded focus:outline-none focus:border-[#ff5a1f]"
              />

              <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none text-[11px]">
                {[
                  { key: 'all', label: 'Todos' },
                  { key: 'autorais', label: 'Autorais' },
                  { key: 'contemporaneos', label: 'Contemporâneos' },
                  { key: 'classicos', label: 'Clássicos' },
                  { key: 'sem_alcool', label: 'Sem Álcool' },
                  { key: 'experiencias', label: 'Experiências' },
                  { key: 'doses', label: 'Novidades' },
                  { key: 'cervejas', label: 'Cervejas' },
                  { key: 'petiscos', label: 'Petiscos' },
                ].map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setItemCategoryFilter(c.key)}
                    className={`px-2.5 py-1 border rounded whitespace-nowrap ${
                      itemCategoryFilter === c.key
                        ? 'bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold border-[#ff5a1f]'
                        : 'bg-[#1a2342] text-neutral-300 border-[#1f2945] hover:text-white'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Product selection list */}
            <div className="flex-1 overflow-y-auto divide-y divide-neutral-800 border border-[#1f2945] rounded-lg pr-1 max-h-56">
              {filteredProductsToLaunch.map((prod) => {
                const isChosen = selectedProductId === prod.id;
                return (
                  <div
                    key={prod.id}
                    onClick={() => setSelectedProductId(prod.id)}
                    className={`p-3 flex items-center justify-between gap-3 text-xs cursor-pointer transition-colors ${
                      isChosen
                        ? 'bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold'
                        : 'bg-[#13192f] text-neutral-200 hover:bg-[#1a2342]'
                    }`}
                  >
                    <div>
                      <span className="font-semibold block">{prod.name}</span>
                      <span className={`text-[10px] ${isChosen ? 'text-white/90' : 'text-neutral-400'}`}>
                        {CATEGORY_LABELS[prod.category]} · Estoque: {prod.stock} {prod.unit}
                      </span>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-bold font-mono">{formatPrice(prod.price)}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Quantity and Modifications/Observations */}
            <div className="space-y-4 pt-2 border-t border-[#1f2945] text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">Quantidade:</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setItemQuantity((prev) => Math.max(1, prev - 1))}
                    className="w-8 h-8 border border-[#253257] bg-[#1a2342] text-white flex items-center justify-center hover:bg-[#202b50] rounded"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono text-base font-bold w-8 text-center text-white">
                    {itemQuantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => setItemQuantity((prev) => prev + 1)}
                    className="w-8 h-8 border border-[#253257] bg-[#1a2342] text-white flex items-center justify-center hover:bg-[#202b50] rounded"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Observação personalizada */}
              <div>
                <label className="block text-neutral-300 mb-1.5 font-medium">
                  Observação:
                </label>
                <input
                  type="text"
                  placeholder="Observação personalizada (ex: pouco doce, sem gelo)..."
                  value={itemNotes}
                  onChange={(e) => setItemNotes(e.target.value)}
                  className="w-full bg-[#1a2342] border border-[#253257] p-2.5 text-xs text-white placeholder-neutral-400 rounded focus:outline-none focus:border-[#ff5a1f]"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddItemModalOpen(false)}
                  className="w-1/3 py-2.5 border border-[#253257] text-neutral-300 hover:bg-[#1a2342] rounded"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!selectedProductId}
                  onClick={handleLaunchItem}
                  className={`w-2/3 py-2.5 text-xs font-bold uppercase tracking-wider rounded transition-colors ${
                    selectedProductId
                      ? 'bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/30 font-bold hover:bg-[#ff723f] cursor-pointer'
                      : 'bg-navy-950 text-neutral-500 border border-navy-800 cursor-not-allowed'
                  }`}
                >
                  Confirmar e Lançar na Comanda
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Thermal Receipt & Bill Split Modal */}
      {isReceiptModalOpen && activeComanda && (
        <ReceiptModal
          comanda={activeComanda}
          onClose={() => setIsReceiptModalOpen(false)}
          onGoToCheckout={() => {
            setIsReceiptModalOpen(false);
            setActiveView('caixa');
          }}
        />
      )}

      {/* Modal: Transferir Item entre Comandas */}
      {transferItemData && (
        <div className="fixed inset-0 z-50 bg-[#0c1122]/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#13192f] border border-[#253257] w-full max-w-md p-5 sm:p-6 space-y-4 rounded-xl shadow-2xl text-white">
            <div className="flex justify-between items-center border-b border-[#1f2945] pb-3">
              <h3 className="font-editorial text-lg font-bold flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-[#ff5a1f]" />
                <span>Transferir Item</span>
              </h3>
              <button
                type="button"
                onClick={() => setTransferItemData(null)}
                className="text-neutral-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <p className="text-neutral-300">
                Item: <strong className="text-white">{transferItemData.productName}</strong>
              </p>

              {transferItemData.maxQty > 1 && (
                <div>
                  <label className="block text-neutral-300 font-semibold mb-1">
                    Quantidade a transferir (máx. {transferItemData.maxQty}):
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={transferItemData.maxQty}
                    value={transferQuantity}
                    onChange={(e) =>
                      setTransferQuantity(Math.max(1, Math.min(transferItemData.maxQty, parseInt(e.target.value, 10) || 1)))
                    }
                    className="w-full bg-[#0c1122] border border-[#253257] p-2.5 text-white font-mono rounded"
                  />
                </div>
              )}

              <div>
                <label className="block text-neutral-300 font-semibold mb-1.5">
                  Comanda de Destino (aberta):
                </label>
                {comandas.filter(
                  (c) =>
                    c.id !== transferItemData.sourceComandaId &&
                    (c.status === 'aberta' || c.status === 'fechando')
                ).length === 0 ? (
                  <p className="text-amber-300 p-3 bg-[#0c1122] border border-[#253257] rounded">
                    Nenhuma outra comanda aberta no momento. Abra uma comanda de destino primeiro.
                  </p>
                ) : (
                  <select
                    value={transferTargetComandaId}
                    onChange={(e) => setTransferTargetComandaId(e.target.value)}
                    className="w-full bg-[#0c1122] border border-[#253257] p-2.5 text-white rounded"
                  >
                    {comandas
                      .filter(
                        (c) =>
                          c.id !== transferItemData.sourceComandaId &&
                          (c.status === 'aberta' || c.status === 'fechando')
                      )
                      .map((c) => {
                        const cname = getCustomerDisplayName(c);
                        return (
                          <option key={c.id} value={c.id}>
                            Comanda {c.number}{cname ? ` · ${cname}` : ''}
                          </option>
                        );
                      })}
                  </select>
                )}
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTransferItemData(null)}
                  className="w-1/2 py-2.5 border border-[#253257] text-neutral-300 hover:bg-[#1a2342] rounded cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!transferTargetComandaId}
                  onClick={() => {
                    if (!transferTargetComandaId) return;
                    transferItemBetweenComandas(
                      transferItemData.sourceComandaId,
                      transferItemData.itemId,
                      transferTargetComandaId,
                      transferQuantity
                    );
                    setTransferItemData(null);
                  }}
                  className="w-1/2 py-2.5 bg-[#ff5a1f] hover:bg-[#ff723f] disabled:opacity-40 text-white font-bold uppercase tracking-wider rounded cursor-pointer"
                >
                  Confirmar Transferência
                </button>
              </div>
            </div>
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
