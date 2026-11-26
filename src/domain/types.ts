// Modelo de datos de PLASTISOF. Todas las existencias se guardan en UNIDADES.

export type Role = 'cajero' | 'almacen' | 'admin';

export interface User {
  id: string;
  name: string;
  role: Role;
  /** Solo datos de prueba (modo local). */
  pin?: string;
  /** En línea: sha256(salt + ':' + pin) en hex, generado en el servidor (supabase/schema.sql). */
  salt?: string;
  pinHash?: string;
}

export type CategoryId = 'desechables' | 'empaques' | 'ecologica' | 'higiene';

export interface Category {
  id: CategoryId;
  label: string;
}

export interface Presentation {
  id: string;
  /** Unidad, Paquete, Fardo… */
  label: string;
  /** Cuántas unidades trae. Unidad = 1. */
  units: number;
}

export interface Product {
  id: string;
  code: string;
  name: string;
  category: CategoryId;
  supplier: string;
  /** Costo por unidad (RD$). */
  cost: number;
  /** Precio detalle por unidad (RD$, sin ITBIS). */
  priceRetail: number;
  /** Precio mayor por unidad (RD$, sin ITBIS). */
  priceWholesale: number;
  /** Desde cuántas unidades en una línea aplica el precio mayor automáticamente. */
  wholesaleMinUnits: number;
  /** Existencia mínima: al llegar aquí aparece la alerta de reposición. */
  minStock: number;
  /** Existencia actual en unidades. Única fuente de verdad, compartida por caja e inventario. */
  stock: number;
  presentations: Presentation[];
  image?: string;
  active: boolean;
}

export type MovementType = 'entrada' | 'venta' | 'devolucion' | 'anulacion' | 'ajuste';

export interface Movement {
  id: string;
  productId: string;
  at: string; // ISO
  userId: string;
  type: MovementType;
  /** Unidades con signo: + suma a la existencia, − resta. */
  qty: number;
  /** Existencia resultante después del movimiento. */
  stockAfter: number;
  /** Venta #, factura de proveedor, etc. */
  ref?: string;
  reason?: string;
}

export type SaleMode = 'detalle' | 'mayor';

export interface TicketLine {
  key: string;
  productId: string;
  presentationId: string;
  qty: number; // en presentaciones
}

export interface PricedLine extends TicketLine {
  name: string;
  presentationLabel: string;
  unitsPer: number;
  totalUnits: number;
  /** Precio por presentación ya aplicado (detalle o mayor). */
  unitPrice: number;
  /** Precio detalle por presentación (para mostrar tachado). */
  retailUnitPrice: number;
  wholesaleApplied: boolean;
  subtotal: number;
  stock: number;
  exceedsStock: boolean;
}

export type PaymentMethod = 'efectivo' | 'tarjeta' | 'transferencia';

export interface Payment {
  method: PaymentMethod;
  amount: number;
}

export type ReceiptChannel = 'impreso' | 'whatsapp' | 'ninguno';

export interface Sale {
  id: string;
  number: number;
  /** Código del equipo (C1, C2…) en modo en línea: la venta se muestra como C1-1001. */
  deviceCode?: string;
  /** Tipo de NCF pedido; en línea el número lo asigna el servidor al sincronizar. */
  ncfType?: 'B01' | 'B02';
  at: string;
  cashierId: string;
  sessionId: string;
  mode: SaleMode;
  customer?: string;
  lines: PricedLine[];
  subtotal: number;
  discount: number;
  itbis: number;
  total: number;
  payments: Payment[];
  /** Devuelta en efectivo. */
  change: number;
  ncf?: string;
  receipt: ReceiptChannel;
  status: 'completada' | 'anulada';
  voidReason?: string;
  voidedBy?: string;
  /** true si se registró sin conexión y falta sincronizar. */
  pendingSync?: boolean;
}

export interface CashSession {
  id: string;
  cashierId: string;
  deviceCode?: string;
  openedAt: string;
  openingAmount: number;
  closedAt?: string;
  countedCash?: number;
}

export interface GoodsReceipt {
  id: string;
  at: string;
  userId: string;
  supplier: string;
  invoice: string;
  lines: { productId: string; units: number; cost: number }[];
}

export interface HeldTicket {
  id: string;
  at: string;
  mode: SaleMode;
  customer?: string;
  lines: TicketLine[];
  discount: number;
}
