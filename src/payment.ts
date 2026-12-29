import { LanguageCode, PaymentMethodHandler, ProductVariant, ShippingMethod, StockLevel, TransactionalConnection } from '@vendure/core';

let connection: TransactionalConnection;

/**
 * Payment without a gateway: bank transfer or cash on handover. The order starts as "authorized" and the owner
 * confirms it once the money arrives.
 *
 * This is also where the last piece is guarded. Stock rows stay locked until the end of the transaction in which
 * Vendure reserves the goods, so a second simultaneous customer sees the reduced stock and is declined.
 */
export const offlinePayment = new PaymentMethodHandler({
  code: 'offline',
  description: [{ languageCode: LanguageCode.cs, value: 'Převod nebo platba při převzetí' }],
  args: {},
  init(injector) { connection = injector.get(TransactionalConnection); },
  async createPayment(ctx, order, amount, _args, _metadata, payment) {
    const decline = (errorMessage: string) => ({ amount, state: 'Declined' as const, errorMessage, metadata: {} });
    if (order.payments?.some(p => p.state === 'Authorized' || p.state === 'Settled')) return decline('UZ_ZAPLACENO');
    const need = new Map<string, number>();
    for (const l of order.lines) {
      const id = String(l.productVariant?.id ?? l.productVariantId);
      need.set(id, (need.get(id) ?? 0) + l.quantity);
    }
    if (!need.size) return decline('PRAZDNY_KOSIK');
    const ids = [...need.keys()];
    const levels = await connection.getRepository(ctx, StockLevel).createQueryBuilder('s')
      .where('s.productVariantId IN (:...ids)', { ids }).orderBy('s.id').setLock('pessimistic_write').getMany();
    // A cart can be a month old, so availability and price are checked against today's state.
    const variants = await connection.getRepository(ctx, ProductVariant).createQueryBuilder('v')
      .innerJoinAndSelect('v.product', 'p').innerJoinAndSelect('v.productVariantPrices', 'price').where('v.id IN (:...ids)', { ids }).getMany();
    for (const [id, quantity] of need) {
      const v = variants.find(x => String(x.id) === id);
      if (!v || !v.enabled || v.deletedAt || !v.product.enabled || v.product.deletedAt) return decline('NENI_V_NABIDCE');
      const price = v.productVariantPrices.find(x => x.currencyCode === order.currencyCode && x.channelId === ctx.channelId)?.price;
      if (order.lines.some(l => String(l.productVariant?.id ?? l.productVariantId) === id && l.listPrice !== price)) return decline('ZMENA_CENY');
      if (String(v.trackInventory) === 'FALSE') continue;
      const free = levels.filter(s => String(s.productVariantId) === id).reduce((n, s) => n + s.stockOnHand - s.stockAllocated, 0);
      if (free < quantity) return decline('VYPRODANO');
    }
    for (const line of order.shippingLines) {
      const method = await connection.getRepository(ctx, ShippingMethod).findOne({ where: { id: line.shippingMethodId ?? -1 } });
      if (!method || method.deletedAt) return decline('ZMENA_DOPRAVY');
      // Cash on delivery has a fee, so it has its own shipping method and cannot be bypassed with cheaper delivery.
      if (method.code === (payment.code === 'prevod' ? 'dobirka' : 'doruceni')) return decline('NESEDI_PLATBA');
      if (line.listPrice !== Number(method.calculator.args.find(a => a.name === 'rate')?.value)) return decline('ZMENA_DOPRAVY');
    }
    return { amount, state: 'Authorized' as const, metadata: {} };
  },
  settlePayment: () => ({ success: true }),
});
