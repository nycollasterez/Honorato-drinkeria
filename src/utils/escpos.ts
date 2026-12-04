import { Comanda, PaymentMethod } from '../types';

const COLS = 48; // Largura padrão 80mm em Fonte A (48 colunas)

const CP850_MAP: Record<string, number> = {
  'ç': 0x87, 'Ç': 0x80,
  'á': 0xA0, 'à': 0x85, 'â': 0x83, 'ã': 0xC6, 'ä': 0x84,
  'Á': 0xB5, 'À': 0xB7, 'Â': 0xB6, 'Ã': 0xC7, 'Ä': 0x8E,
  'é': 0x82, 'è': 0x8A, 'ê': 0x88, 'ë': 0x89,
  'É': 0x90, 'È': 0xD4, 'Ê': 0xD2, 'Ë': 0xD3,
  'í': 0xA1, 'ì': 0x8D, 'î': 0x8C, 'ï': 0x8B,
  'Í': 0xD6, 'Ì': 0xDE, 'Î': 0xD7, 'Ï': 0xD8,
  'ó': 0xA2, 'ò': 0x95, 'ô': 0x93, 'õ': 0xE4, 'ö': 0x94,
  'Ó': 0xE0, 'Ò': 0xE3, 'Ô': 0xE2, 'Õ': 0xE5, 'Ö': 0x99,
  'ú': 0xA3, 'ù': 0x97, 'û': 0x96, 'ü': 0x81,
  'Ú': 0xE9, 'Ù': 0xEB, 'Û': 0xEA, 'Ü': 0x9A,
  'º': 0xA7, 'ª': 0xA6, '°': 0xF8, '·': 0xFA, '–': 0x2D, '—': 0x2D,
};

function encodeCP850(text: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code <= 0x7E) {
      bytes.push(code);
    } else if (CP850_MAP[ch] !== undefined) {
      bytes.push(CP850_MAP[ch]);
    } else if (ch === '\n') {
      bytes.push(0x0A);
    } else {
      // Fallback para caractere ASCII aproximado sem acento
      const normalized = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const normCode = normalized.charCodeAt(0);
      bytes.push(normCode >= 0x20 && normCode <= 0x7E ? normCode : 0x3F);
    }
  }
  return bytes;
}

class EscPosBuilder {
  private buf: number[] = [];

  constructor() {
    // ESC @ (Reset) + ESC t 2 (Code Page CP850)
    this.buf.push(0x1B, 0x40, 0x1B, 0x74, 0x02);
  }

  align(mode: 'left' | 'center' | 'right'): this {
    const n = mode === 'center' ? 1 : mode === 'right' ? 2 : 0;
    this.buf.push(0x1B, 0x61, n);
    return this;
  }

  bold(on: boolean): this {
    this.buf.push(0x1B, 0x45, on ? 1 : 0);
    return this;
  }

  size(mode: 'normal' | 'tall' | 'wide' | 'large'): this {
    const n = mode === 'tall' ? 0x01 : mode === 'wide' ? 0x10 : mode === 'large' ? 0x11 : 0x00;
    this.buf.push(0x1D, 0x21, n);
    return this;
  }

  line(text = ''): this {
    this.buf.push(...encodeCP850(text), 0x0A);
    return this;
  }

  hr(char = '-'): this {
    return this.align('left').line(char.repeat(COLS));
  }

  row(left: string, right: string): this {
    const maxLeft = Math.max(1, COLS - right.length - 1);
    const l = left.length > maxLeft ? left.slice(0, maxLeft) : left;
    const spaces = Math.max(1, COLS - l.length - right.length);
    return this.align('left').line(`${l}${' '.repeat(spaces)}${right}`);
  }

  feed(lines = 1): this {
    for (let i = 0; i < lines; i++) this.buf.push(0x0A);
    return this;
  }

  cut(): this {
    // Avança 4 linhas e executa corte parcial (GS V 66 4)
    this.feed(4);
    this.buf.push(0x1D, 0x56, 0x42, 0x04);
    return this;
  }

  toBase64(): string {
    const bytes = new Uint8Array(this.buf);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }
}

const fmtPrice = (val: number | string | undefined | null): string => {
  const num = typeof val === 'number' ? val : parseFloat(String(val ?? 0).replace(',', '.')) || 0;
  return `R$ ${num.toFixed(2).replace('.', ',')}`;
};

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  pix: 'PIX Instantaneo',
  cartao_credito: 'Cartao de Credito',
  cartao_debito: 'Cartao de Debito',
  dinheiro: 'Dinheiro Especie',
  fiado: 'Fiado / Permuta',
  misto: 'Pagamento Misto',
};

export function buildComandaEscPos(
  comanda: Comanda,
  receiptType: 'cliente' | 'estabelecimento'
): string {
  const b = new EscPosBuilder();
  const closedDate = comanda.closedAt ? new Date(comanda.closedAt) : new Date();
  const expirationDate = new Date(closedDate.getTime() + 30 * 24 * 60 * 60 * 1000);
  const authCode = `POM-${Math.abs(comanda.id.split('').reduce((acc, ch) => (acc << 5) - acc + ch.charCodeAt(0), 0) % 9000 + 1000)}-${closedDate.getFullYear()}`;

  const subtotal = comanda.items.reduce((acc, i) => acc + i.unitPrice * i.quantity, 0);
  const serviceAmount = comanda.includeServiceCharge ? (subtotal * comanda.serviceChargePercent) / 100 : 0;
  const discountAmount = comanda.discountAmount || 0;
  const total = Math.max(0, subtotal + serviceAmount - discountAmount);

  const customerName = comanda.customerName?.trim();
  const displayCustomer = customerName && !/^mesa(\s*\d+)?$/i.test(customerName) ? customerName : null;

  b.align('center')
    .bold(true)
    .size('large')
    .line('POMPEIA DRINKERIA')
    .size('normal')
    .line(receiptType === 'cliente'
      ? (comanda.status === 'paga' ? '*** VIA DO CLIENTE ***' : 'CONFERENCIA DA COMANDA')
      : '*** VIA DO ESTABELECIMENTO ***')
    .bold(false)
    .line(receiptType === 'cliente' ? 'Documento nao fiscal para conferencia' : 'ARQUIVO FISCAL INTERNO (30 DIAS)')
    .line(`${closedDate.toLocaleDateString('pt-BR')} - ${closedDate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`)
    .hr('=');

  b.bold(true)
    .row(`Comanda ${comanda.number}`, comanda.status === 'paga' ? 'PAGA' : 'EM ABERTO')
    .bold(false);

  if (displayCustomer) {
    b.row('Cliente:', displayCustomer);
  }
  if (receiptType === 'estabelecimento') {
    b.row('Autenticacao:', authCode);
    b.row('Validade:', expirationDate.toLocaleDateString('pt-BR'));
  }

  b.hr('-');
  b.bold(true).row('QTD / DESCRICAO', 'VALOR').bold(false);

  for (const item of comanda.items) {
    const left = `${item.quantity}x ${item.productName}`;
    const right = fmtPrice(item.unitPrice * item.quantity);
    b.row(left, right);
    if (item.notes) {
      b.align('left').line(`   Obs: ${item.notes}`);
    }
  }

  b.hr('-');
  b.row('Subtotal:', fmtPrice(subtotal));
  if (comanda.includeServiceCharge && serviceAmount > 0) {
    b.row(`Servico (${comanda.serviceChargePercent}%):`, fmtPrice(serviceAmount));
  }
  if (discountAmount > 0) {
    b.row('Desconto:', `-${fmtPrice(discountAmount)}`);
  }

  b.hr('-');
  b.bold(true)
    .size('tall')
    .row(comanda.status === 'paga' ? 'TOTAL PAGO:' : 'TOTAL A PAGAR:', fmtPrice(total))
    .size('normal')
    .bold(false);

  if (comanda.status === 'paga' && comanda.paymentMethod) {
    b.row('Pagamento:', PAYMENT_LABELS[comanda.paymentMethod] || comanda.paymentMethod);
  }

  if (receiptType === 'estabelecimento') {
    b.feed(2)
      .align('center')
      .line('________________________________________')
      .line('Assinatura do Cliente / Controle Caixa');
  }

  b.hr('=')
    .align('center')
    .bold(true)
    .line('Agradecemos a sua visita e preferencia!')
    .line('POMPEIA DRINKERIA')
    .bold(false)
    .cut();

  return b.toBase64();
}

export function buildManagerReportEscPos(
  reportData: {
    periodName: string;
    closedBy: string;
    totalRevenue: number;
    comandasCount: number;
    ticketMedio: number;
    serviceCharge: number;
    initialCash: number;
    payments: { dinheiro: number };
    suprimentos: number;
    sangrias: number;
    cashDrawerTotal: number;
  },
  paymentBreakdown: Array<{ label: string; amount: number; pct: number | string }>,
  showDrawer: boolean
): string {
  const b = new EscPosBuilder();
  const now = new Date();

  b.align('center')
    .bold(true)
    .size('large')
    .line('POMPEIA DRINKERIA')
    .size('normal')
    .line('RELATORIO GERENCIAL')
    .line(reportData.periodName)
    .bold(false)
    .line(`Emissao: ${now.toLocaleDateString('pt-BR')} ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`)
    .line(`Responsavel: ${reportData.closedBy}`)
    .hr('=');

  b.bold(true)
    .row('Faturamento Bruto:', fmtPrice(reportData.totalRevenue))
    .bold(false)
    .row('Comandas Pagas:', String(reportData.comandasCount))
    .row('Ticket Medio:', fmtPrice(reportData.ticketMedio))
    .row('Servico (10%):', fmtPrice(reportData.serviceCharge))
    .hr('-');

  b.bold(true).align('left').line('FORMAS DE PAGAMENTO').bold(false);
  for (const pm of paymentBreakdown) {
    b.row(pm.label, `${fmtPrice(pm.amount)} (${pm.pct}%)`);
  }

  if (showDrawer) {
    b.hr('-')
      .bold(true).align('left').line('CONCILIACAO DA GAVETA').bold(false)
      .row('Fundo Abertura:', fmtPrice(reportData.initialCash))
      .row('Vendas Dinheiro:', fmtPrice(reportData.payments.dinheiro))
      .row('Suprimentos (+):', fmtPrice(reportData.suprimentos))
      .row('Sangrias (-):', `-${fmtPrice(reportData.sangrias)}`)
      .bold(true)
      .row('SALDO EM GAVETA:', fmtPrice(reportData.cashDrawerTotal))
      .bold(false);
  }

  b.feed(2)
    .align('center')
    .line('________________________________________')
    .line('Assinatura da Gerencia')
    .cut();

  return b.toBase64();
}

export function buildCashClosingEscPos(cashRegister: {
  sessionId?: string;
  openedBy?: string;
  initialCash: number;
  byPaymentMethod: {
    pix: number;
    cartao_debito: number;
    cartao_credito: number;
    dinheiro: number;
    fiado?: number;
  };
  totalServiceCharge: number;
  totalRevenue: number;
  currentCashBalance: number;
}): string {
  const b = new EscPosBuilder();
  const now = new Date();

  b.align('center')
    .bold(true)
    .size('large')
    .line('POMPEIA DRINKERIA')
    .size('normal')
    .line('FECHAMENTO DE CAIXA')
    .bold(false)
    .line(`Emissao: ${now.toLocaleDateString('pt-BR')} ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`)
    .line(`Sessao: ${cashRegister.sessionId || 'Turno Atual'}`)
    .line(`Operador: ${cashRegister.openedBy || 'Operador do Caixa'}`)
    .hr('=');

  b.row('Fundo Abertura:', fmtPrice(cashRegister.initialCash))
    .row('Vendas PIX:', fmtPrice(cashRegister.byPaymentMethod.pix))
    .row('Vendas Debito:', fmtPrice(cashRegister.byPaymentMethod.cartao_debito))
    .row('Vendas Credito:', fmtPrice(cashRegister.byPaymentMethod.cartao_credito))
    .row('Vendas Dinheiro:', fmtPrice(cashRegister.byPaymentMethod.dinheiro))
    .row('Fiado / Permuta:', fmtPrice(cashRegister.byPaymentMethod.fiado || 0));

  if (cashRegister.totalServiceCharge > 0) {
    b.row('Taxa Servico (10%):', fmtPrice(cashRegister.totalServiceCharge));
  }

  b.hr('-')
    .bold(true)
    .size('tall')
    .row('FATURAMENTO:', fmtPrice(cashRegister.totalRevenue))
    .size('normal')
    .row('SALDO GAVETA:', fmtPrice(cashRegister.currentCashBalance))
    .bold(false);

  b.feed(2)
    .align('center')
    .line('________________________________________')
    .line('Assinatura do Operador')
    .cut();

  return b.toBase64();
}

export function buildBarOrderEscPos(
  comanda: Comanda,
  newItems: Array<{ productName: string; quantity: number; notes?: string; addedBy?: string }>
): string {
  const b = new EscPosBuilder();
  const now = new Date();
  const customerName = comanda.customerName?.trim();
  const displayCustomer = customerName && !/^mesa(\s*\d+)?$/i.test(customerName) ? customerName : null;
  const waiter = newItems.find((i) => i.addedBy)?.addedBy || (comanda as { waiterName?: string }).waiterName;

  b.align('center')
    .bold(true)
    .size('tall')
    .line('POMPEIA DRINKERIA')
    .size('normal')
    .line('*** PEDIDO PARA O BAR ***')
    .bold(false)
    .hr('=');

  b.bold(true)
    .size('large')
    .align('center')
    .line(`COMANDA ${comanda.number}`)
    .size('normal')
    .align('left')
    .bold(false)
    .row('Hora:', `${now.toLocaleDateString('pt-BR')} ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`);

  if (displayCustomer) {
    b.row('Cliente:', displayCustomer);
  }
  if (waiter) {
    b.row('Garcom:', waiter);
  }

  b.hr('-');

  for (const item of newItems) {
    b.bold(true)
      .size('tall')
      .align('left')
      .line(`${item.quantity}x ${item.productName}`)
      .size('normal')
      .bold(false);

    if (item.notes) {
      b.bold(true)
        .line(`   OBS: ${item.notes}`)
        .bold(false);
    }
  }

  b.hr('=').cut();

  return b.toBase64();
}
