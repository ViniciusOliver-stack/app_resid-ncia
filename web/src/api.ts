export type Role = 'admin' | 'member';

export type Me = {
  id: number;
  username: string;
  displayName: string;
  email: string | null;
  role: Role;
  color: string;
  mustChangePassword: boolean;
  totpEnabled: boolean;
};

export type Member = { id: number; displayName: string; color: string; role: Role; active: boolean };

export type AdminUser = Member & {
  username: string;
  email: string | null;
  mustChangePassword: boolean;
  totpEnabled: boolean;
  locked: boolean;
  createdAt: string;
};

export type DeviceSession = { id: number; userAgent: string | null; createdAt: string; lastSeenAt: string; current: boolean };

export type ChargeShare = { userId: number; amountCents: number; paidCents: number; remainingCents: number };

export type Charge = {
  id: number;
  kind: 'fixa' | 'compra';
  recurringId: number | null;
  competence: string | null;
  title: string;
  description: string | null;
  icon: string;
  totalCents: number;
  paidCents: number;
  store: string | null;
  dueDate: string | null;
  status: 'paga' | 'pendente' | 'vencida';
  archived: boolean;
  createdBy: number;
  /** Foto do boleto/conta, se houver: abre em /api/attachments/<id>. */
  attachmentId: number | null;
  /** Morador que recebe as partes dos outros (quem adiantou a compra); null = ninguém entre os moradores. */
  payeeId: number | null;
  tags: Tag[];
  shares: ChargeShare[];
};

export type Tag = { id: number; name: string; color: string };

export type ActivityEvent = {
  id: number;
  at: string;
  actorId: number | null;
  action: string;
  targetId: number | null;
  detail: Record<string, unknown> | string | null;
};

export type Bill = {
  id: number;
  title: string;
  category: 'aluguel' | 'condominio' | 'consumo' | 'assinatura' | 'outros';
  icon: string;
  amountCents: number | null;
  dueDay: number;
  active: boolean;
  startsOn: string;
  tags: Tag[];
  participants: { userId: number; weight: number }[];
};

export type BillInput = {
  title: string;
  category: Bill['category'];
  icon: string;
  amountCents: number | null;
  dueDay: number;
  startsOn: string;
  tagIds: number[];
  participants: { userId: number; weight: number }[];
};

export type PaymentMethod = 'pix' | 'credito' | 'debito' | 'dinheiro' | 'boleto' | 'transferencia';

export type Payment = {
  id: number;
  payerId: number;
  amountCents: number;
  method: PaymentMethod;
  paidAt: string;
  note: string | null;
  /** Foto do comprovante, se houver. */
  attachmentId: number | null;
  creditCents: number;
  allocations: { chargeId: number; title: string; beneficiaryId: number; amountCents: number; auto: boolean }[];
};

export type MemberSummary = { userId: number; owedCents: number; paidCents: number; remainingCents: number; creditCents: number };
export type Debt = { fromId: number; toId: number; cents: number };
export type Settlement = { id: number; fromId: number; toId: number; amountCents: number; settledOn: string; note: string | null };

export type Division =
  | { participants: number[] }
  | { shares: { userId: number; amountCents: number }[] };

export type PaymentInput = {
  amountCents: number;
  method: PaymentMethod;
  paidAt: string;
  mode: 'auto' | 'manual' | 'credit';
  allocations: { chargeId: number; beneficiaryId: number; amountCents: number }[];
  note?: string | null;
  attachmentId?: number | null;
};

export type Confidence = 'sem_dados' | 'baixa' | 'boa';

export type VrCard = {
  id: number;
  userId: number;
  label: string;
  rechargeDay: number;
  rechargeAmountCents: number;
  balanceCents: number;
  nextRechargeDate: string | null;
  centsPerDay: number;
  confidence: Confidence;
  runoutDate: string | null;
  shortfallDate: string | null;
  uncoveredDays: number;
  monthlyRechargeCents: number;
  monthlySpendCents: number;
};

export type VrHouse = Omit<VrCard, 'id' | 'userId' | 'label' | 'rechargeDay' | 'rechargeAmountCents'> & {
  series: { date: string; balanceCents: number }[];
};

export type VrTransaction = {
  id: number;
  kind: 'recarga' | 'gasto' | 'ajuste';
  amountCents: number;
  occurredOn: string;
  note: string | null;
  auto: boolean;
  createdBy: number;
  fromPurchase: boolean;
};

export type Unit = 'un' | 'kg' | 'g' | 'l' | 'ml' | 'pct' | 'cx';

export type Product = {
  id: number;
  name: string;
  unit: Unit;
  category: string;
  status: 'tem' | 'acabando' | 'comprar';
  onList: boolean;
  onHand: number;
  activeLot: { id: number; quantity: number; boughtOn: string; boughtBy: number; priceCents: number | null } | null;
  avgDurationDays: number | null;
  expectedEndDate: string | null;
  daysLeft: number | null;
  lastPriceCents: number | null;
  spentCents: number;
  spentThisMonthCents: number;
  purchases: number;
};

export type ListItem = {
  id: number;
  productId: number;
  name: string;
  unit: Unit;
  quantity: number;
  note: string | null;
  assigneeId: number | null;
  status: string;
  reason: 'acabando' | 'acabou' | null;
  createdBy: number;
  createdAt: string;
  closedAt: string | null;
};

/** O que a leitura de uma nota de mercado sugere. Nada disso está salvo: a pessoa confere antes. */
export type ScannedItem = { name: string; quantity: number; unit: Unit; totalCents: number | null; productId: number | null; productName: string | null };
export type ScannedReceipt = { store: string | null; date: string | null; totalCents: number | null; items: ScannedItem[] };
export type ReceiptInput = {
  store?: string | null;
  boughtOn?: string;
  vrCardId?: number | null;
  items: { productId?: number; name?: string; unit?: Unit; quantity: number; priceCents?: number | null }[];
};

/** Boleto ou conta lido de uma foto. Valor e vencimento "fromCode" vêm do cálculo da linha digitável (confiáveis). */
export type BoletoReading = {
  title: string;
  beneficiary: string | null;
  amountCents: number | null;
  dueDate: string | null;
  code: string | null;
  category: 'aluguel' | 'condominio' | 'consumo' | 'assinatura' | 'outros';
  fromCode: boolean;
  codeInvalid: boolean;
  attachmentId: number;
};
export type ComprovanteReading = {
  amountCents: number | null;
  paidOn: string | null;
  method: PaymentMethod;
  payerName: string | null;
  recipientName: string | null;
  description: string | null;
  attachmentId: number;
};

export type StockInput = {
  productId?: number;
  name?: string;
  unit?: Unit;
  quantity: number;
  priceCents?: number | null;
  store?: string | null;
  vrCardId?: number | null;
  boughtOn?: string;
};

export type Notice = {
  id: number;
  body: string;
  createdBy: number;
  createdAt: string;
  doneAt: string | null;
  doneBy: number | null;
  recipients: number[];
};

export type AppNotification = {
  id: number;
  kind: 'aviso' | 'conta' | 'vr' | 'despensa' | 'lista' | 'acerto' | 'sistema';
  title: string;
  body: string | null;
  link: string | null;
  createdAt: string;
  read: boolean;
};

export type Overview = {
  month: string;
  me: { owedCents: number; paidCents: number; remainingCents: number; creditCents: number };
  house: { owedCents: number; paidCents: number; remainingCents: number };
  purchases: { remainingCents: number; open: number };
  dueSoon: { chargeId: number; title: string; kind: 'fixa' | 'compra'; dueDate: string; daysLeft: number; remainingCents: number }[];
  debts: Debt[];
  vr: { house: VrHouse; mine: VrCard | null; cards: number };
  pantry: {
    total: number;
    acabando: number;
    comprar: number;
    attention: { id: number; name: string; status: 'tem' | 'acabando' | 'comprar'; onList: boolean; daysLeft: number | null }[];
  };
  shopping: { open: number; mine: number };
  notices: { forMe: number; latest: { id: number; body: string; createdBy: number; createdAt: string }[] };
  unread: number;
  activity: ActivityEvent[];
};

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Avisa o app quando a sessão cai, para voltar à tela de login. */
export const sessionEvents = new EventTarget();

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', 'Sem conexão com o servidor.');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new ApiError(res.status, data?.error?.code ?? 'unknown', data?.error?.message ?? 'Algo deu errado.');
    if (err.code === 'unauthenticated' || err.code === 'password_change_required') {
      sessionEvents.dispatchEvent(new Event(err.code));
    }
    throw err;
  }
  return data as T;
}

export const api = {
  me: () => request<{ user: Me }>('GET', '/auth/me'),
  login: (username: string, password: string) =>
    request<{ status: 'ok'; user: Me } | { status: 'mfa_required' }>('POST', '/auth/login', { username, password }),
  loginSecondFactor: (code: string) => request<{ status: 'ok'; user: Me }>('POST', '/auth/login/2fa', { code }),
  logout: () => request<void>('POST', '/auth/logout'),
  changePassword: (current: string, next: string) => request<{ user: Me }>('POST', '/auth/password', { current, next }),

  setupTotp: () => request<{ secret: string; qr: string }>('POST', '/auth/2fa/setup'),
  enableTotp: (code: string) => request<{ recoveryCodes: string[] }>('POST', '/auth/2fa/enable', { code }),
  disableTotp: (password: string, code: string) => request<{ user: Me }>('POST', '/auth/2fa/disable', { password, code }),

  sessions: () => request<{ sessions: DeviceSession[] }>('GET', '/auth/sessions'),
  endSession: (id: number) => request<void>('DELETE', `/auth/sessions/${id}`),

  users: () => request<{ users: (Member | AdminUser)[] }>('GET', '/users'),
  colors: () => request<{ colors: { name: string; taken: boolean }[] }>('GET', '/users/colors'),
  createUser: (input: { username: string; displayName: string; email: string | null; role: Role; color: string }) =>
    request<{ user: AdminUser; generatedPassword: string }>('POST', '/users', input),
  updateUser: (id: number, patch: Partial<{ displayName: string; email: string | null; role: Role; color: string; active: boolean }>) =>
    request<{ user: AdminUser }>('PATCH', `/users/${id}`, patch),
  resetPassword: (id: number) => request<{ generatedPassword: string }>('POST', `/users/${id}/reset-password`),
  resetTotp: (id: number) => request<{ user: AdminUser }>('POST', `/users/${id}/reset-2fa`),

  bills: () => request<{ bills: Bill[] }>('GET', '/bills'),
  createBill: (input: BillInput) => request<{ bill: Bill }>('POST', '/bills', input),
  updateBill: (id: number, patch: Partial<BillInput> & { active?: boolean; effectiveFrom?: 'current' | 'next' }) =>
    request<{ bill: Bill; releasedCents: number; updatedCharges: number; archivedCharges: number; keptPaidCharges: number }>('PATCH', `/bills/${id}`, patch),
  setBillMonth: (id: number, month: string, amountCents: number, attachmentId?: number | null) =>
    request<{ chargeId: number }>('POST', `/bills/${id}/charge`, { month, amountCents, attachmentId }),
  scanStatus: () => request<{ enabled: boolean }>('GET', '/finance/scan/status'),
  scanBoleto: (image: { mime: string; data: string }) => request<BoletoReading>('POST', '/finance/scan/boleto', { image }),
  scanComprovante: (image: { mime: string; data: string }) => request<ComprovanteReading>('POST', '/finance/scan/comprovante', { image }),
  attachToCharge: (id: number, attachmentId: number) => request<{ ok: true }>('POST', `/finance/charges/${id}/attachment`, { attachmentId }),

  monthCharges: (month: string) => request<{ month: string; charges: Charge[] }>('GET', `/finance/charges?kind=fixa&month=${month}`),
  purchases: (archived = false) => request<{ charges: Charge[] }>('GET', `/finance/charges?kind=compra${archived ? '&archived=1' : ''}`),
  openCharges: () => request<{ charges: Charge[] }>('GET', '/finance/open'),
  createPurchase: (input: { title: string; description: string | null; icon: string; totalCents: number; store: string | null; dueDate: string | null; tagIds: number[]; division: Division; attachmentId?: number | null; payeeId?: number | null }) =>
    request<{ charge: Charge }>('POST', '/finance/charges', input),
  updateCharge: (id: number, patch: Partial<{ title: string; description: string | null; icon: string; store: string | null; dueDate: string | null; totalCents: number; tagIds: number[]; division: Division; releasePayments: boolean; payeeId: number | null }>) =>
    request<{ charge: Charge; releasedCents: number }>('PATCH', `/finance/charges/${id}`, patch),
  vr: () => request<{ cards: VrCard[]; house: VrHouse }>('GET', '/vr'),
  createCard: (input: { userId?: number; label: string; rechargeDay: number; rechargeAmountCents: number; initialBalanceCents: number }) =>
    request<{ id: number }>('POST', '/vr/cards', input),
  updateCard: (id: number, patch: { label?: string; rechargeDay?: number; rechargeAmountCents?: number }) =>
    request<{ ok: true }>('PATCH', `/vr/cards/${id}`, patch),
  cardTransactions: (id: number) =>
    request<{ balanceCents: number; transactions: VrTransaction[] }>('GET', `/vr/cards/${id}/transactions`),
  addVrTransaction: (id: number, input: { kind: VrTransaction['kind']; amountCents: number; occurredOn: string; note: string | null }) =>
    request<{ id: number }>('POST', `/vr/cards/${id}/transactions`, input),
  deleteVrTransaction: (id: number) => request<void>('DELETE', `/vr/transactions/${id}`),

  pantry: () => request<{ products: Product[]; spentThisMonthCents: number; units: Unit[]; scanEnabled: boolean }>('GET', '/pantry'),
  scanReceipt: (images: { mime: string; data: string }[]) => request<ScannedReceipt>('POST', '/pantry/scan', { images }),
  saveReceipt: (input: ReceiptInput) => request<{ count: number; totalCents: number; newProducts: number }>('POST', '/pantry/receipt', input),
  addStock: (input: StockInput) => request<{ productId: number; lotId: number }>('POST', '/pantry/stock', input),
  markLow: (id: number) => request<{ addedToList: boolean }>('POST', `/pantry/products/${id}/low`),
  markFinished: (id: number) => request<{ addedToList: boolean; durationDays: number }>('POST', `/pantry/products/${id}/finished`, {}),
  restoreProduct: (id: number) => request<{ ok: true }>('POST', `/pantry/products/${id}/restore`),
  listProduct: (id: number) => request<{ id: number }>('POST', `/pantry/products/${id}/list`),

  shopping: () => request<{ open: ListItem[]; bought: ListItem[] }>('GET', '/pantry/shopping'),
  addListItem: (input: { productId?: number; name?: string; unit?: Unit; quantity: number; note?: string | null; assigneeId?: number | null }) =>
    request<{ id: number }>('POST', '/pantry/shopping', input),
  updateListItem: (id: number, patch: { quantity?: number; note?: string | null; assigneeId?: number | null }) =>
    request<{ ok: true }>('PATCH', `/pantry/shopping/${id}`, patch),
  removeListItem: (id: number) => request<void>('DELETE', `/pantry/shopping/${id}`),
  checkout: (input: { items: { itemId: number; priceCents: number | null; quantity?: number }[]; store: string | null; vrCardId: number | null; boughtOn: string }) =>
    request<{ count: number; totalCents: number }>('POST', '/pantry/shopping/checkout', input),

  overview: () => request<Overview>('GET', '/overview'),

  notices: () => request<{ open: Notice[]; done: Notice[] }>('GET', '/notices'),
  createNotice: (input: { body: string; all?: boolean; recipientIds?: number[] }) => request<{ id: number }>('POST', '/notices', input),
  doneNotice: (id: number) => request<{ ok: true }>('POST', `/notices/${id}/done`),
  reopenNotice: (id: number) => request<{ ok: true }>('POST', `/notices/${id}/reopen`),
  deleteNotice: (id: number) => request<void>('DELETE', `/notices/${id}`),

  notifications: () => request<{ unread: number; notifications: AppNotification[] }>('GET', '/notifications'),
  unreadCount: () => request<{ unread: number }>('GET', '/notifications/count'),
  markRead: (ids?: number[]) => request<{ unread: number }>('POST', '/notifications/read', ids ? { ids } : {}),
  pushKey: () => request<{ publicKey: string }>('GET', '/push/key'),
  pushStatus: () => request<{ devices: number }>('GET', '/push/status'),
  pushSubscribe: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }) => request<{ ok: true }>('POST', '/push/subscribe', sub),
  pushUnsubscribe: (endpoint: string) => request<void>('POST', '/push/unsubscribe', { endpoint }),
  pushTest: () => request<{ ok: true }>('POST', '/push/test'),

  tags: () => request<{ tags: Tag[] }>('GET', '/finance/tags'),
  createTag: (name: string, color: string) => request<{ tag: Tag }>('POST', '/finance/tags', { name, color }),
  useCredit: (allocations: { chargeId: number; amountCents: number }[]) =>
    request<{ usedCents: number }>('POST', '/finance/credit/use', { allocations }),
  activity: (opts: { userId?: number; before?: number } = {}) => {
    const q = new URLSearchParams({ limit: '40' });
    if (opts.userId) q.set('userId', String(opts.userId));
    if (opts.before) q.set('before', String(opts.before));
    return request<{ events: ActivityEvent[]; nextBefore: number | null }>('GET', `/activity?${q}`);
  },
  deleteCharge: (id: number) => request<void>('DELETE', `/finance/charges/${id}`),

  summary: (month: string) => request<{ month: string; members: MemberSummary[] }>('GET', `/finance/summary?month=${month}`),
  balances: () => request<{ debts: Debt[]; myCreditCents: number }>('GET', '/finance/balances'),
  payments: (userId?: number) => request<{ payments: Payment[] }>('GET', `/finance/payments${userId ? `?userId=${userId}` : ''}`),
  pay: (input: PaymentInput) => request<{ paymentId: number; creditCents: number }>('POST', '/finance/payments', input),
  deletePayment: (id: number) => request<void>('DELETE', `/finance/payments/${id}`),
  settlements: () => request<{ settlements: Settlement[] }>('GET', '/finance/settlements'),
  settle: (toId: number, amountCents: number, note: string | null) =>
    request<{ id: number }>('POST', '/finance/settlements', { toId, amountCents, note }),
  deleteSettlement: (id: number) => request<void>('DELETE', `/finance/settlements/${id}`),
};

export const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : 'Algo deu errado.');
