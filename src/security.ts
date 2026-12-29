import {
  AssetPreviewStrategy, ChannelService, Customer, defaultOrderProcess, DefaultActiveOrderStrategy, GuestCheckoutStrategy, Injector, NativeAuthenticationStrategy,
  Order, OrderByCodeAccessStrategy, OrderProcess, RequestContext, TransactionalConnection, User, UserInputError,
} from '@vendure/core';
import { ASTVisitor, GraphQLError, Kind, ValidationContext } from 'graphql';
import { isIPv6 } from 'node:net';
import sharp from 'sharp';

// ---------------------------------------------------------------- sign-in

const LIMIT = 10, WINDOW = 15 * 60_000;
const attempts = new Map<string, { n: number; reset: number }>();

/** With IPv6 everyone owns a whole /64, so the range is counted, not the single address. */
function ipKey(ip = 'neznama') {
  if (!isIPv6(ip)) return ip;
  if (ip.startsWith('::ffff:')) return ip.slice(7);
  const [head, tail = ''] = ip.split('::'), h = head.split(':').filter(Boolean), t = tail.split(':').filter(Boolean);
  const full = ip.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  return full.slice(0, 4).map(x => parseInt(x, 16).toString(16)).join(':');
}

/**
 * Password guessing brake: 10 failures per 15 minutes per address. It sits at the password check itself, so
 * several logins in one request do not bypass it, and a signed-in owner is not affected.
 */
export class LimitedLogin extends NativeAuthenticationStrategy {
  async authenticate(ctx: RequestContext, data: Parameters<NativeAuthenticationStrategy['authenticate']>[1]): Promise<User | false> {
    const now = Date.now(), key = ipKey(ctx.req?.ip);
    let a = attempts.get(key);
    if (!a || a.reset < now) {
      if (attempts.size > 10_000) for (const [k, v] of attempts) if (v.reset < now) attempts.delete(k);
      attempts.set(key, (a = { n: 0, reset: now + WINDOW }));
    }
    if (a.n >= LIMIT) return false;
    a.n++; // counted first, so parallel attempts do not help
    const user = await super.authenticate(ctx, data);
    if (user) a.n--;
    return user;
  }
}

// ---------------------------------------------------------------- public API

const BLOCKED = new Set([
  // The shop has no customer accounts. Open registration could overload the server and block someone else's e-mail.
  'registerCustomerAccount', 'verifyCustomerAccount', 'refreshCustomerVerification', 'requestPasswordReset', 'resetPassword',
  'requestUpdateCustomerEmailAddress', 'updateCustomerEmailAddress', 'login', 'authenticate',
  // A list with no length limit. The web adds items one by one.
  'addItemsToOrder',
  // The original photo may contain its location.
  'source',
]);
const MAX_MUTATIONS = 5;

/** Rule for shop-api: only what the web needs. Also covers aliases and fragments. */
export function shopApiRule(context: ValidationContext): ASTVisitor {
  let mutations = 0;
  return {
    Field(node) {
      if (BLOCKED.has(node.name.value)) context.reportError(new GraphQLError('This feature is not available.', { nodes: node }));
      if (context.getParentType()?.name === 'Mutation' && ++mutations === MAX_MUTATIONS + 1) context.reportError(new GraphQLError('Too many operations at once.'));
    },
    Document(node) {
      if (node.definitions.filter(d => d.kind === Kind.OPERATION_DEFINITION).length > 1) context.reportError(new GraphQLError('Only one operation per request.'));
    },
  };
}

// ---------------------------------------------------------------- orders

/** The Vendure default shows a fresh order, address included, to anyone who knows its code. */
export class OwnOrdersOnly implements OrderByCodeAccessStrategy {
  canAccessOrder(ctx: RequestContext, order: Order) {
    return !!ctx.activeUserId && ctx.activeUserId === order.customer?.user?.id;
  }
}

/**
 * Locks the order while it changes. Without it one could pay for a cheap cart while adding expensive goods to it.
 */
export class LockedActiveOrder extends DefaultActiveOrderStrategy {
  private db: TransactionalConnection;
  async init(injector: Injector) {
    await super.init(injector);
    this.db = injector.get(TransactionalConnection);
  }
  async determineActiveOrder(ctx: RequestContext) {
    const id = ctx.session?.activeOrderId;
    if (id) await this.db.getRepository(ctx, Order).query('select id from "order" where id = $1 for update', [id]);
    return super.determineActiveOrder(ctx);
  }
}

export const singleEmail = /^[^\s@<>"(),:;\\[\]]{1,64}@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z0-9-]{2,}$/i;
export const oneLine = (s: string | null | undefined) => (s ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();

/**
 * Every order gets its own customer record. The default looks up by e-mail, then edits and returns someone else's record,
 * so knowing an e-mail was enough to see the phone number.
 */
export class SeparateGuests implements GuestCheckoutStrategy {
  private db: TransactionalConnection;
  private channels: ChannelService;
  init(injector: Injector) {
    this.db = injector.get(TransactionalConnection);
    this.channels = injector.get(ChannelService);
  }
  async setCustomerForOrder(ctx: RequestContext, order: Order, input: Parameters<GuestCheckoutStrategy['setCustomerForOrder']>[2]) {
    const emailAddress = input.emailAddress.trim();
    if (emailAddress.length > 200 || !singleEmail.test(emailAddress)) throw new UserInputError('Zkontrolujte e-mail.');
    const customer = new Customer({
      ...(order.customer && !order.customer.user ? { id: order.customer.id } : {}), emailAddress,
      firstName: oneLine(input.firstName).slice(0, 200), lastName: oneLine(input.lastName).slice(0, 200), phoneNumber: oneLine(input.phoneNumber).slice(0, 40),
    });
    if (!customer.id) await this.channels.assignToCurrentChannel(customer, ctx);
    return this.db.getRepository(ctx, Customer).save(customer);
  }
}

/** Only an order that went through payment, and so through the stock check, may become paid. Applies to zero prices too. */
const paymentRequired: OrderProcess<any> = {
  onTransitionStart(from, to, { order }) {
    if (from === 'ArrangingPayment' && (to === 'PaymentSettled' || to === 'PaymentAuthorized') && !order.payments?.some(p => p.state === 'Authorized' || p.state === 'Settled')) return 'VYPRODANO';
  },
};
export const orderProcess = [defaultOrderProcess, paymentRequired];

// ---------------------------------------------------------------- images

/** Preview with a size limit: a small file can hold hundreds of megapixels and crash the server. */
export class SafePreview implements AssetPreviewStrategy {
  async generatePreviewImage(_ctx: RequestContext, _mime: string, data: Buffer) {
    try {
      return await sharp(data, { limitInputPixels: 50_000_000 }).rotate().resize(2000, 2000, { fit: 'inside', withoutEnlargement: true }).toBuffer();
    } catch {
      throw new UserInputError('The image cannot be processed. JPG, PNG and WebP up to 50 megapixels are allowed.');
    }
  }
}
