import { describe, expect, it } from 'vitest';
import { changeDue, money, priceLine, stockStatus, totals } from './rules';
import { adjustStock, completeSale, openSession, receiveGoods, summarizeSession, voidSale } from '../data/store';
import { seedState } from '../data/seed';

const vaso = () => seedState().products.find((p) => p.code === '7460123400128')!;

describe('precios', () => {
  it('formatea RD$ con dos decimales', () => {
    expect(money(1250)).toBe('RD$ 1,250.00');
  });

  it('un fardo de 1000 vasos cobra 1000 unidades y aplica precio mayor automático', () => {
    const p = vaso();
    const fardo = p.presentations.find((x) => x.label === 'Fardo')!;
    const l = priceLine({ key: 'a', productId: p.id, presentationId: fardo.id, qty: 1 }, p, 'detalle');
    expect(l.totalUnits).toBe(1000);
    expect(l.wholesaleApplied).toBe(true);
    expect(l.unitPrice).toBe(700);
  });

  it('por debajo del mínimo mayorista usa precio detalle', () => {
    const p = vaso();
    const l = priceLine({ key: 'a', productId: p.id, presentationId: p.presentations[1].id, qty: 2 }, p, 'detalle');
    expect(l.wholesaleApplied).toBe(false);
    expect(l.subtotal).toBe(42.5);
  });

  it('ITBIS 18 % sobre subtotal menos descuento', () => {
    const t = totals([{ subtotal: 1000 } as never], 100);
    expect(t.itbis).toBe(162);
    expect(t.total).toBe(1062);
  });

  it('devuelta en pago mixto', () => {
    expect(changeDue(1062, [{ method: 'tarjeta', amount: 500 }, { method: 'efectivo', amount: 600 }])).toEqual({ paid: 1100, remaining: 0, change: 38 });
  });
});

describe('inventario ↔ caja', () => {
  const sell = (units: 'Fardo' | 'Unidad', qty: number) => {
    let s = seedState();
    const { state, session } = openSession(s, 'u-caja', 2000);
    s = state;
    const p = s.products.find((x) => x.code === '7460123400128')!;
    const pres = p.presentations.find((x) => x.label === units)!;
    const r = completeSale(s, {
      lines: [{ key: 'k', productId: p.id, presentationId: pres.id, qty }],
      mode: 'detalle', discount: 0, payments: [{ method: 'efectivo', amount: 100000 }],
      receipt: 'ninguno', cashierId: 'u-caja', sessionId: session.id,
    });
    return { ...r, p, session };
  };

  it('la venta resta del inventario en unidades y deja el movimiento en el kardex', () => {
    const { state, p, sale } = sell('Fardo', 2);
    const after = state.products.find((x) => x.id === p.id)!;
    expect(after.stock).toBe(p.stock - 2000);
    expect(state.movements[0]).toMatchObject({ type: 'venta', qty: -2000, stockAfter: after.stock, ref: `Venta #${sale.number}` });
  });

  it('la anulación devuelve la existencia y exige administrador', () => {
    const { state, p, sale } = sell('Unidad', 10);
    expect(() => voidSale(state, sale.id, 'u-caja', 'error')).toThrow();
    const s2 = voidSale(state, sale.id, 'u-admin', 'Cliente devolvió');
    expect(s2.products.find((x) => x.id === p.id)!.stock).toBe(p.stock);
    expect(s2.sales[0].status).toBe('anulada');
  });

  it('no vende agotados sin permiso de administrador', () => {
    let s = seedState();
    const { state, session } = openSession(s, 'u-caja', 0);
    s = state;
    const bandeja = s.products.find((x) => x.stock === 0)!;
    expect(() => completeSale(s, {
      lines: [{ key: 'k', productId: bandeja.id, presentationId: bandeja.presentations[0].id, qty: 1 }],
      mode: 'detalle', discount: 0, payments: [{ method: 'efectivo', amount: 100 }], receipt: 'ninguno', cashierId: 'u-caja', sessionId: session.id,
    })).toThrow(/agotado/);
  });

  it('no vende más de lo que hay sin permiso de administrador', () => {
    let s = seedState();
    const { state, session } = openSession(s, 'u-caja', 0);
    s = state;
    const guantes = s.products.find((x) => x.code === '7460123403217')!; // 14 cajas
    const input = {
      lines: [{ key: 'k', productId: guantes.id, presentationId: guantes.presentations[0].id, qty: 20 }],
      mode: 'detalle' as const, discount: 0, payments: [{ method: 'efectivo' as const, amount: 100000 }], receipt: 'ninguno' as const, cashierId: 'u-caja', sessionId: session.id,
    };
    expect(() => completeSale(s, input)).toThrow(/Solo quedan 14/);
    expect(completeSale(s, { ...input, allowOutOfStock: true }).state.products.find((x) => x.id === guantes.id)!.stock).toBe(-6);
  });

  it('la entrada de mercancía suma y no acepta la misma factura dos veces', () => {
    const s = seedState();
    const p = s.products[0];
    const input = { supplier: 'Dart Caribe', invoice: 'B0100000123', userId: 'u-almacen', updateCost: true, lines: [{ productId: p.id, units: 500, cost: 0.6 }] };
    const s2 = receiveGoods(s, input);
    expect(s2.products[0].stock).toBe(p.stock + 500);
    expect(s2.products[0].cost).toBe(0.6);
    expect(() => receiveGoods(s2, input)).toThrow(/ya fue registrada/);
  });

  it('el ajuste exige motivo', () => {
    const s = seedState();
    expect(() => adjustStock(s, { productId: 'p1', counted: 10, reason: '', userId: 'u-almacen' })).toThrow();
    expect(adjustStock(s, { productId: 'p1', counted: 12390, reason: 'Conteo', userId: 'u-almacen' }).movements[0].qty).toBe(-10);
  });

  it('el cuadre calcula el efectivo esperado descontando la devuelta', () => {
    const { state, session, sale } = sell('Unidad', 10);
    const sum = summarizeSession(state, session.id);
    expect(sum.expectedCash).toBe(2000 + sale.total);
  });

  it('estado de existencia', () => {
    expect(stockStatus({ stock: 0, minStock: 5 })).toBe('out');
    expect(stockStatus({ stock: 5, minStock: 5 })).toBe('low');
    expect(stockStatus({ stock: 6, minStock: 5 })).toBe('ok');
  });
});
