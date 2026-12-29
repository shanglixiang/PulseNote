import test from 'node:test';
import assert from 'node:assert/strict';
import { DavFileRequester, isUsableEtag, syncSnapshotWithRemote } from '../src/shared/webdavSync';
import { TodoItem, WorkspaceSnapshot } from '../src/shared/types';

function todo(id: string, title: string, updatedAt: string): TodoItem {
  return {
    id,
    title,
    notes: '',
    scope: 'daily',
    targetDate: '2026-12-26T00:00:00.000Z',
    dueDate: null,
    parentWeeklyTodoID: null,
    priority: 1,
    tags: [],
    isCompleted: false,
    completedAt: null,
    createdAt: updatedAt,
    updatedAt,
    reminder: null,
    isPinned: false,
    isDeleted: false
  };
}

function snap(todos: TodoItem[]): WorkspaceSnapshot {
  return { schemaVersion: 1, todos, notes: [], tags: [], customDayMarks: {}, updatedAt: '2026-12-26T00:00:00.000Z' };
}

interface FakeServerOptions {
  honorConditionals?: boolean;
  weakEtags?: boolean;
  noEtags?: boolean;
  /** Called right before a PUT is processed (simulates another device writing concurrently). */
  beforePut?: (server: FakeServer, putIndex: number) => void;
  /** Always answer PUT with this status (to simulate broken servers). */
  forcePutStatus?: number;
}

class FakeServer {
  body: string | null = null;
  version = 0;
  puts: Array<Record<string, string>> = [];
  constructor(private opts: FakeServerOptions = {}) {}

  get etag(): string | null {
    if (this.body === null || this.opts.noEtags) return null;
    return this.opts.weakEtags ? `W/"v${this.version}"` : `"v${this.version}"`;
  }

  write(body: string) {
    this.body = body;
    this.version += 1;
  }

  requester: DavFileRequester = async (method, headers, body) => {
    if (method === 'GET') {
      if (this.body === null) return { status: 404, body: '' };
      return { status: 200, body: this.body, etag: this.etag };
    }
    const idx = this.puts.length;
    this.puts.push(headers);
    this.opts.beforePut?.(this, idx);
    if (this.opts.forcePutStatus) return { status: this.opts.forcePutStatus, body: '' };
    const honor = this.opts.honorConditionals ?? true;
    if (honor) {
      const ifMatch = headers['If-Match'];
      const ifNoneMatch = headers['If-None-Match'];
      if (ifMatch && ifMatch !== this.etag) return { status: 412, body: '' };
      if (ifNoneMatch === '*' && this.body !== null) return { status: 412, body: '' };
    }
    this.write(body ?? '');
    return { status: this.version === 1 ? 201 : 204, body: '' };
  };
}

test('isUsableEtag accepts strong tags and rejects weak / empty tags', () => {
  assert.equal(isUsableEtag('"abc"'), true);
  assert.equal(isUsableEtag('W/"abc"'), false);
  assert.equal(isUsableEtag(''), false);
  assert.equal(isUsableEtag(null), false);
});

test('first sync creates remote file with If-None-Match: *', async () => {
  const server = new FakeServer();
  const res = await syncSnapshotWithRemote(snap([todo('a', 'A', '2026-12-26T01:00:00Z')]), server.requester);
  assert.equal(res.ok, true);
  assert.equal(server.puts[0]['If-None-Match'], '*');
  assert.equal(JSON.parse(server.body!).todos.length, 1);
});

test('sync uses If-Match and re-merges when another device writes concurrently (no lost update)', async () => {
  const server = new FakeServer({
    beforePut: (s, idx) => {
      if (idx === 0) {
        // Device B sneaks in a write between our GET and PUT
        const remote = JSON.parse(s.body!);
        remote.todos.push(todo('b', 'From device B', '2026-12-26T02:00:00Z'));
        s.write(JSON.stringify(remote));
      }
    }
  });
  server.write(JSON.stringify(snap([todo('base', 'Base', '2026-12-26T00:30:00Z')])));

  const local = snap([
    todo('base', 'Base', '2026-12-26T00:30:00Z'),
    todo('a', 'From device A', '2026-12-26T01:00:00Z')
  ]);
  const res = await syncSnapshotWithRemote(local, server.requester);
  assert.equal(res.ok, true);
  assert.equal(res.ok && res.attempts, 2);
  assert.equal(server.puts[0]['If-Match'], '"v1"');
  const ids = JSON.parse(server.body!).todos.map((t: TodoItem) => t.id).sort();
  assert.deepEqual(ids, ['a', 'b', 'base']);
  assert.deepEqual(res.ok && res.merged.todos.map((t) => t.id).sort(), ['a', 'b', 'base']);
});

test('weak or missing ETags fall back to unconditional PUT', async () => {
  for (const opts of [{ weakEtags: true }, { noEtags: true }]) {
    const server = new FakeServer(opts);
    server.write(JSON.stringify(snap([])));
    const res = await syncSnapshotWithRemote(snap([todo('a', 'A', '2026-12-26T01:00:00Z')]), server.requester);
    assert.equal(res.ok, true);
    assert.equal(server.puts[0]['If-Match'], undefined);
  }
});

test('servers that always reject conditional writes degrade to plain PUT instead of getting stuck', async () => {
  let rejectConditional = true;
  const server = new FakeServer();
  server.write(JSON.stringify(snap([])));
  const broken: DavFileRequester = async (method, headers, body) => {
    if (method === 'PUT' && rejectConditional && (headers['If-Match'] || headers['If-None-Match'])) {
      server.puts.push(headers);
      return { status: 412, body: '' };
    }
    return server.requester(method, headers, body);
  };
  const res = await syncSnapshotWithRemote(snap([todo('a', 'A', '2026-12-26T01:00:00Z')]), broken);
  assert.equal(res.ok, true);
  assert.equal(res.ok && res.usedConditionalWrite, false);
  assert.equal(res.ok && res.attempts, 3);
  rejectConditional = false;
});

test('persistent concurrent writers give up without overwriting, and corrupt remote JSON is never overwritten', async () => {
  const busy = new FakeServer({
    beforePut: (s) => {
      s.write(s.body ?? '{}');
    }
  });
  busy.write(JSON.stringify(snap([])));
  const res = await syncSnapshotWithRemote(snap([]), busy.requester, 3);
  assert.equal(res.ok, false);
  assert.equal(!res.ok && res.conflict, true);

  const corrupt = new FakeServer();
  corrupt.write('{ not json');
  const res2 = await syncSnapshotWithRemote(snap([]), corrupt.requester);
  assert.equal(res2.ok, false);
  assert.equal(corrupt.puts.length, 0);
  assert.equal(corrupt.body, '{ not json');
});

test('non-success HTTP statuses surface to caller', async () => {
  const server = new FakeServer({ forcePutStatus: 507 });
  const res = await syncSnapshotWithRemote(snap([]), server.requester);
  assert.equal(res.ok, false);
  assert.equal(!res.ok && res.status, 507);
});

test('emptied trash purge tombstones prevent remote WebDAV from resurrecting deleted items', async () => {
  const tOld = '2026-12-26T01:00:00.000Z';
  const tPurge = '2026-12-26T02:00:00.000Z';
  const server = new FakeServer();
  const remoteDeleted = { ...todo('gone-1', 'Deleted Task', tOld), isDeleted: true };
  server.write(
    JSON.stringify({
      schemaVersion: 1,
      todos: [todo('keep-1', 'Active Task', tOld), remoteDeleted],
      notes: [],
      tags: [],
      customDayMarks: {},
      updatedAt: tOld
    })
  );

  // Local client emptied the recycle bin and recorded purge tombstone for `gone-1`
  const local: WorkspaceSnapshot = {
    schemaVersion: 1,
    todos: [todo('keep-1', 'Active Task', tOld)],
    notes: [],
    tags: [],
    customDayMarks: {},
    purgedTodoIds: { 'gone-1': tPurge },
    updatedAt: tPurge
  };

  const res = await syncSnapshotWithRemote(local, server.requester);
  assert.equal(res.ok, true);
  assert.ok(res.ok);
  assert.deepEqual(res.merged.todos.map((t) => t.id), ['keep-1']);
  assert.equal(res.merged.purgedTodoIds?.['gone-1'], tPurge);

  // Remote WebDAV file is updated without the purged item and carries the tombstone
  const uploaded = JSON.parse(server.body!) as WorkspaceSnapshot;
  assert.deepEqual(uploaded.todos.map((t) => t.id), ['keep-1']);
  assert.equal(uploaded.purgedTodoIds?.['gone-1'], tPurge);
});
