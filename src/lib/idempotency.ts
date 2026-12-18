import { NextFunction, Request, Response } from 'express';

export type SavedResponse = {
  status: number;
  body: unknown;
};

type Waiter = {
  promise: Promise<SavedResponse>;
  resolve: (value: SavedResponse) => void;
  settled: boolean;
};

const saved = new Map<string, SavedResponse>();
const waiting = new Map<string, Waiter>();

export function beginIdempotent(key: string):
  | { state: 'done'; saved: SavedResponse }
  | { state: 'wait'; promise: Promise<SavedResponse> }
  | { state: 'fresh'; finish: (value: SavedResponse) => void } {
  const hit = saved.get(key);
  if (hit) return { state: 'done', saved: hit };
  const existing = waiting.get(key);
  if (existing) return { state: 'wait', promise: existing.promise };

  let resolve: (value: SavedResponse) => void = () => undefined;
  const promise = new Promise<SavedResponse>((done) => {
    resolve = done;
  });
  const waiter: Waiter = { promise, resolve, settled: false };
  waiting.set(key, waiter);
  return {
    state: 'fresh',
    finish: (value) => {
      if (waiter.settled) return;
      waiter.settled = true;
      if (value.status < 500) {
        saved.set(key, value);
        if (saved.size > 2000) {
          const oldest = saved.keys().next().value;
          if (oldest) saved.delete(oldest);
        }
      }
      waiting.delete(key);
      resolve(value);
    },
  };
}

export function resetIdempotency() {
  saved.clear();
  waiting.clear();
}

export function idempotency(req: Request, res: Response, next: NextFunction) {
  const key = req.get('x-idempotency-key');
  if (!key || req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  if (key.length > 80) {
    res.status(400).json({ error: 'Invalid idempotency key' });
    return;
  }

  const claim = beginIdempotent(key);
  if (claim.state === 'done') {
    res.status(claim.saved.status).json(claim.saved.body);
    return;
  }
  if (claim.state === 'wait') {
    void claim.promise.then((result) => {
      if (!res.headersSent) res.status(result.status).json(result.body);
    });
    return;
  }

  let finished = false;
  const complete = (status: number, body: unknown) => {
    if (finished) return;
    finished = true;
    claim.finish({ status, body });
  };
  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    complete(res.statusCode || 200, body);
    return originalJson(body);
  }) as Response['json'];
  res.on('finish', () => {
    if (!finished) complete(res.statusCode || 200, {});
  });
  next();
}
