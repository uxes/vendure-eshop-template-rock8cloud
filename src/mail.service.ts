import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { EventBus, JobQueue, JobQueueService, Logger, Order, OrderPlacedEvent, OrderService, TransactionalConnection, UserInputError } from '@vendure/core';
import net from 'node:net';
import nodemailer from 'nodemailer';
import { CatalogService } from './catalog.service';
import { mail, publicUrl } from './env';
import type { Withdrawal } from './withdrawal';
import { oneLine, singleEmail } from './security';

type To = 'owner' | 'customer';
const relations = ['lines', 'lines.productVariant', 'customer', 'shippingLines', 'shippingLines.shippingMethod', 'payments'] as any;
const reason = (e: any) => oneLine(`${e.code ?? ''} ${e.response ?? e.message}`).slice(0, 300);

/** Resolves to 'open', or to the reason why a TCP connection could not be made. */
const probe = (host: string, port: number) => new Promise<string>(resolve => {
  const socket = net.connect({ host, port }), done = (r: string) => { socket.destroy(); resolve(r); };
  socket.setTimeout(8_000, () => done('timeout')).once('connect', () => done('open')).once('error', (e: any) => done(e.code ?? 'error'));
});

/** E-mail to the owner and the customer. Without SMTP_URL nothing is sent; orders are in the admin and visible to AI. */
@Injectable()
export class MailService implements OnApplicationBootstrap {
  private queue: JobQueue<{ orderId?: string; withdrawalId?: string; to: To }>;
  private transport = mail && nodemailer.createTransport({ url: mail.url, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 } as any);
  constructor(private bus: EventBus, private jobs: JobQueueService, private orders: OrderService, private catalog: CatalogService, private connection: TransactionalConnection) {}

  async onApplicationBootstrap() {
    if (!mail) return Logger.info('SMTP_URL is not set, no e-mails are sent.', 'Mail');
    this.queue = await this.jobs.createQueue({ name: 'objednavka-email', process: async job => {
      if (job.data.withdrawalId) return this.sendWithdrawal(job.data.withdrawalId, job.data.to);
      const o = await this.orders.findOne(await this.catalog.adminCtx(), job.data.orderId!, relations);
      if (o) await this.send(o, job.data.to).catch(e => { Logger.warn(`E-mail for order ${o.code} not sent: ${reason(e)}`, 'Mail'); throw e; });
    } });
    void this.check();
    this.bus.ofType(OrderPlacedEvent).subscribe(e => {
      for (const to of ['owner', 'customer'] as const) void this.queue.add({ orderId: String(e.order.id), to }, { retries: 12 }).catch(err => Logger.error(String(err), 'Mail'));
    });
  }

  /** Logs at startup whether mail works. Never logs the user name or password. */
  private async check() {
    let host = '', port = 0;
    try {
      const u = new URL(mail!.url);
      host = u.hostname.replace(/^\[|\]$/g, '');
      port = Number(u.port) || (u.protocol === 'smtps:' ? 465 : 587);
      await this.transport!.verify();
      Logger.info(`SMTP ${host}:${port} works, login accepted.`, 'Mail');
    } catch (e) {
      if (!host) return Logger.error('SMTP_URL is not a valid address. Example: smtps://user%40example.com:password@smtp.example.com:465', 'Mail');
      const ports = [...new Set([port, 465, 587, 443])], found = await Promise.all(ports.map(async p => `${p} ${await probe(host, p)}`));
      Logger.error(`SMTP ${host}:${port} does not work: ${reason(e)}. Ports as seen from this server: ${found.join(', ')}. If only the mail ports time out, the hosting blocks outgoing mail.`, 'Mail');
    }
  }

  /** Sends the confirmation of an existing order again. Only the owner and that order's customer can receive it. */
  async resend(code: string, to: To[]) {
    if (!mail) throw new UserInputError('Mail is not set up. Add SMTP_URL and MAIL_FROM to the service.');
    const o = await this.orders.findOneByCode(await this.catalog.adminCtx(), code, relations);
    if (!o?.orderPlacedAt) throw new UserInputError('No order has this code. Find it with list_orders.');
    const results = [];
    for (const who of to) {
      try {
        const address = await this.send(o, who);
        results.push(address ? { to: who, address, sent: true } : { to: who, sent: false, error: 'A valid e-mail address is missing.' });
      } catch (e: any) {
        results.push({ to: who, sent: false, error: reason(e) });
      }
    }
    return { order: code, results };
  }

  /** Queues the legally required confirmation for the customer and a notice for the owner. Returns false when mail is off. */
  async withdrawal(w: Withdrawal) {
    if (!mail) return false;
    for (const to of ['customer', 'owner'] as const) await this.queue.add({ withdrawalId: String(w.id), to }, { retries: 12 });
    return true;
  }

  private async sendWithdrawal(id: string, who: To) {
    const ctx = await this.catalog.adminCtx(), shop = await this.catalog.info(ctx), owner = who === 'owner';
    const w = (await this.connection.rawConnection.getRepository('withdrawal').findOneBy({ id: id as any })) as Withdrawal | null;
    const to = owner ? shop.email : w?.email;
    if (!w || !to || !singleEmail.test(to)) return;
    const when = w.createdAt.toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' });
    await this.transport!.sendMail({
      from: mail!.from ?? shop.email, to: { name: '', address: to }, replyTo: owner ? { name: '', address: w.email } : shop.email || undefined,
      subject: owner ? `Odstoupení od smlouvy, objednávka ${w.orderCode}` : `${shop.shopName}: potvrzení o přijetí odstoupení od smlouvy`,
      text: [
        owner ? 'Zákazník odstoupil od smlouvy. Peníze je nutné vrátit do 14 dnů.' : 'Potvrzujeme, že jsme přijali vaše odstoupení od smlouvy.',
        owner && !w.verified ? 'Číslo objednávky a e-mail neodpovídají žádné objednávce. Ověřte údaje u zákazníka.' : '', '',
        `Přijato: ${when}`, `Číslo objednávky: ${w.orderCode}`, `Jméno: ${w.name}`, `E-mail: ${w.email}`, ...(w.note ? [`Poznámka: ${w.note}`] : []),
        ...(owner ? [] : ['', `Zboží pošlete zpět do 14 dnů na adresu: ${shop.address}`, '', shop.shopName, shop.phone]),
      ].join('\n'),
    });
    Logger.info(`Withdrawal e-mail for order ${w.orderCode} sent (${who}).`, 'Mail');
  }

  private async send(o: Order, who: To) {
    const { customer } = o, shop = await this.catalog.info(await this.catalog.adminCtx()), owner = who === 'owner';
    const to = owner ? shop.email : customer?.emailAddress;
    if (!customer || !to || !singleEmail.test(to)) return;
    const kc = (n: number) => (n / 100).toLocaleString('cs-CZ') + ' Kč', a = o.shippingAddress;
    const legal = owner ? '' : (await this.catalog.legal(await this.catalog.adminCtx())).terms;
    const transfer = o.payments.some(p => p.method === 'prevod');
    await this.transport!.sendMail({
      from: mail!.from ?? shop.email, to: { name: '', address: to },
      replyTo: owner ? { name: '', address: customer.emailAddress } : shop.email || undefined,
      subject: owner ? `Nová objednávka ${o.code} za ${kc(o.totalWithTax)}` : `${shop.shopName}: objednávka ${o.code}`,
      text: [
        owner ? 'Přišla nová objednávka.' : 'Děkujeme za objednávku. Brzy se ozveme.', '',
        ...o.lines.map(l => `${l.quantity}× ${l.productVariant.name}: ${kc(l.proratedLinePriceWithTax)}`),
        `Celkem: ${kc(o.totalWithTax)}`, '',
        transfer ? `Platba převodem${shop.bankAccount ? ` na účet ${shop.bankAccount}, variabilní symbol ${o.code}` : ', údaje pošleme'}` : o.shippingLines.some(s => s.shippingMethod?.code === 'dobirka') ? 'Platba na dobírku' : 'Platba při převzetí',
        `Převzetí: ${o.shippingLines.map(s => s.shippingMethod?.code === 'odber' ? 'osobní odběr' : 'doručení').join(', ')}`,
        ...(owner ? ['', 'Údaje od zákazníka:', [a.fullName, customer.emailAddress, a.phoneNumber || customer.phoneNumber].map(oneLine).filter(Boolean).join(', '), [a.streetLine1, a.postalCode, a.city].map(oneLine).filter(Boolean).join(', '), `${publicUrl}/dashboard/orders/${o.id}`] 
          : ['', `Od smlouvy můžete odstoupit do 14 dnů od převzetí zboží: ${publicUrl}/#/odstoupeni`, '', shop.shopName, shop.phone, ...(legal ? ['', '—'.repeat(20), 'OBCHODNÍ PODMÍNKY', '', legal.replace(/^## /gm, '')] : [])]),
      ].join('\n'),
    });
    Logger.info(`E-mail for order ${o.code} sent (${who}).`, 'Mail');
    return to;
  }
}
