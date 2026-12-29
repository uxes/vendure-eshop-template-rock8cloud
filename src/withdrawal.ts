import { Injectable } from '@nestjs/common';
import { DeepPartial, OrderService, RequestContext, TransactionalConnection, UserInputError, VendureEntity } from '@vendure/core';
import { Column, Entity } from 'typeorm';
import { CatalogService } from './catalog.service';
import { MailService } from './mail.service';
import { oneLine, singleEmail } from './security';

/** A consumer's withdrawal from a contract (§ 1830a of the Czech Civil Code). Kept even when no order matches: the shop must accept it and sort it out later. */
@Entity('withdrawal')
export class Withdrawal extends VendureEntity {
  // Assigned here, not in super(): class fields would overwrite the values with undefined.
  constructor(input?: DeepPartial<Withdrawal>) { super(); Object.assign(this, input); }
  @Column() name: string;
  @Column() orderCode: string;
  @Column() email: string;
  @Column('text', { default: '' }) note: string;
  /** True when the order exists and belongs to the same e-mail address. */
  @Column({ default: false }) verified: boolean;
}

const WINDOW_MS = 3_600_000, PER_VISITOR = 5, TOTAL = 300;

@Injectable()
export class WithdrawalService {
  private recent: Array<{ at: number; ip: string }> = [];
  constructor(private connection: TransactionalConnection, private orders: OrderService, private catalog: CatalogService, private mails: MailService) {}

  /** The answer never says whether the order exists, so nobody can probe order codes or e-mails. */
  async submit(input: any, ip: string) {
    const field = (k: string, max: number) => (typeof input?.[k] === 'string' ? oneLine(input[k]).trim().slice(0, max) : '');
    const name = field('name', 200), orderCode = field('orderCode', 40), email = field('email', 200), note = field('note', 1000);
    if (!name || !orderCode) throw new UserInputError('Vyplňte prosím jméno a číslo objednávky.');
    if (!singleEmail.test(email)) throw new UserInputError('E-mail nemá správný tvar.');
    this.limit(ip);
    const ctx = await this.catalog.adminCtx();
    const order = await this.orders.findOneByCode(ctx, orderCode, ['customer'] as any);
    const verified = !!order?.orderPlacedAt && order.customer?.emailAddress.toLowerCase() === email.toLowerCase();
    const saved = await this.connection.getRepository(ctx, Withdrawal).save(new Withdrawal({ name, orderCode, email, note, verified }));
    if (verified) await this.orders.addNoteToOrder(ctx, { id: order!.id, isPublic: false, note: `Zákazník odstoupil od smlouvy.${note ? ` Poznámka: ${note}` : ''}` });
    return { received: saved.createdAt, mailed: await this.mails.withdrawal(saved) };
  }

  list(ctx: RequestContext) { return this.connection.getRepository(ctx, Withdrawal).find({ order: { id: 'DESC' }, take: 50 }); }

  /** The form sends an e-mail to an address typed by a stranger, so it must not work as a mail cannon. */
  private limit(ip: string) {
    const now = Date.now();
    this.recent = this.recent.filter(r => now - r.at < WINDOW_MS);
    if (this.recent.length >= TOTAL || this.recent.filter(r => r.ip === ip).length >= PER_VISITOR) throw new UserInputError('Formulář je teď přetížený. Odstoupení prosím pošlete e-mailem na adresu obchodu.');
    this.recent.push({ at: now, ip });
  }
}
