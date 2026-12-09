import { describe, expect, test } from 'bun:test';
import type { AuthorizationModel, Tuple } from '@openfga-admin/shared';
import {
  buildReadBody,
  buildWriteBody,
  groupByType,
  matchesSearch,
  normalizeUser,
  orderTypes,
  orphanReason,
  planTupleUpdate,
  type ReadPage,
  scanTuples,
  subjectKind,
} from './tuples';

const t = (user: string, relation: string, object: string): Tuple => ({
  key: { user, relation, object },
  timestamp: '',
});

describe('normalizeUser', () => {
  test('adds user: to a bare uuid', () => {
    expect(normalizeUser(' 7c9e6679 ')).toBe('user:7c9e6679');
  });
  test('keeps typed subjects', () => {
    expect(normalizeUser('role:CS#assignee')).toBe('role:CS#assignee');
    expect(normalizeUser('user:*')).toBe('user:*');
  });
  test('empty stays empty', () => {
    expect(normalizeUser('  ')).toBe('');
  });
});

describe('subjectKind', () => {
  test('classifies', () => {
    expect(subjectKind('user:abc')).toBe('user');
    expect(subjectKind('user:*')).toBe('wildcard');
    expect(subjectKind('role:CS#assignee')).toBe('userset');
  });
});

describe('orderTypes / groupByType', () => {
  test('role and module first, others keep order', () => {
    expect(orderTypes(['user', 'revenue_plan', 'module', 'role'])).toEqual([
      'role',
      'module',
      'user',
      'revenue_plan',
    ]);
  });
  test('groups by object type with role first', () => {
    const groups = groupByType([
      t('user:1', 'cs_owner', 'revenue_plan:p1'),
      t('user:1', 'assignee', 'role:CS'),
    ]);
    expect(groups.map((g) => g.type)).toEqual(['role', 'revenue_plan']);
  });
});

describe('buildReadBody', () => {
  test('type + user is server filtered', () => {
    expect(buildReadBody({ type: 'role', user: 'user:1' })).toEqual({
      tuple_key: { object: 'role:', user: 'user:1' },
    });
  });
  test('full object with relation', () => {
    expect(buildReadBody({ type: 'module', objectId: 'portal', relation: 'can_view' })).toEqual({
      tuple_key: { object: 'module:portal', relation: 'can_view' },
    });
  });
  test('type only has no tuple_key (Read API requires a user with a type-only object)', () => {
    expect(buildReadBody({ type: 'module', relation: 'can_view' })).toEqual({});
  });
});

describe('matchesSearch', () => {
  test('checks type, relation, user and object id', () => {
    const tuple = t('role:CS#assignee', 'can_view', 'module:portal');
    expect(matchesSearch(tuple, { type: 'module', relation: 'can_view' })).toBe(true);
    expect(matchesSearch(tuple, { type: 'role' })).toBe(false);
    expect(matchesSearch(tuple, { user: 'role:CS#assignee', objectId: 'portal' })).toBe(true);
    expect(matchesSearch(tuple, { relation: 'can_edit' })).toBe(false);
  });
});

describe('scanTuples', () => {
  const pages: ReadPage[] = [
    { tuples: [t('u:1', 'a', 'role:x'), t('u:1', 'a', 'module:m1')], continuation_token: 'p2' },
    { tuples: [t('u:1', 'a', 'module:m2')], continuation_token: 'p3' },
    { tuples: [t('u:1', 'a', 'module:m3')], continuation_token: '' },
  ];
  const reader = () => {
    let i = 0;
    const calls: Record<string, unknown>[] = [];
    return {
      calls,
      read: async (body: Record<string, unknown>) => {
        calls.push(body);
        return pages[i++];
      },
    };
  };

  test('walks past the first page to find matches', async () => {
    const r = reader();
    const res = await scanTuples(r.read, { type: 'module' }, { target: 10, maxScan: 1000 });
    expect(res.tuples.map((x) => x.key.object)).toEqual(['module:m1', 'module:m2', 'module:m3']);
    expect(res.next).toBeUndefined();
    expect(res.scanned).toBe(4);
    expect(r.calls[1]?.continuation_token).toBe('p2');
  });

  test('stops at target and returns a token to resume', async () => {
    const r = reader();
    const res = await scanTuples(r.read, { type: 'module' }, { target: 2, maxScan: 1000 });
    expect(res.tuples).toHaveLength(2);
    expect(res.next).toBe('p3');
  });

  test('stops at maxScan', async () => {
    const r = reader();
    const res = await scanTuples(r.read, { type: 'zzz' }, { target: 5, maxScan: 3 });
    expect(res.tuples).toHaveLength(0);
    expect(res.next).toBe('p3');
  });
});

const model: AuthorizationModel = {
  id: 'm1',
  schema_version: '1.1',
  type_definitions: [
    { type: 'user' },
    {
      type: 'role',
      relations: { assignee: { this: {} } },
      metadata: { relations: { assignee: { directly_related_user_types: [{ type: 'user' }] } } },
    },
    {
      type: 'module',
      relations: { can_view: { this: {} }, can_view_all: { this: {} } },
      metadata: {
        relations: {
          can_view: {
            directly_related_user_types: [
              { type: 'role', relation: 'assignee' },
              { type: 'user', wildcard: {} },
            ],
          },
          can_view_all: { directly_related_user_types: [{ type: 'role', relation: 'assignee' }] },
        },
      },
    },
    {
      type: 'plan',
      relations: { step_role: { this: {} } },
      metadata: {
        relations: {
          step_role: { directly_related_user_types: [{ type: 'role', condition: 'step_is' }] },
        },
      },
    },
  ],
  conditions: { step_is: { name: 'step_is', expression: 'true' } },
};

describe('orphanReason', () => {
  const reason = (tuple: Tuple) => orphanReason(tuple, model);
  test('valid tuples', () => {
    expect(reason(t('user:1', 'assignee', 'role:CS'))).toBeUndefined();
    expect(reason(t('role:CS#assignee', 'can_view', 'module:portal'))).toBeUndefined();
    expect(reason(t('user:*', 'can_view', 'module:portal'))).toBeUndefined();
  });
  test('unknown type or relation', () => {
    expect(reason(t('user:1', 'assignee', 'team:x'))).toContain('not in the model');
    expect(reason(t('user:1', 'owner', 'role:CS'))).toContain('not defined');
  });
  test('subject not allowed by the relation', () => {
    expect(reason(t('user:1', 'can_view_all', 'module:portal'))).toContain(
      'not an allowed subject'
    );
    expect(reason(t('user:*', 'can_view_all', 'module:portal'))).toContain(
      'not an allowed subject'
    );
    expect(reason(t('team:a', 'assignee', 'role:CS'))).toContain('Subject type');
  });
  test('conditions', () => {
    const withCond = (name: string): Tuple => ({
      key: { ...t('role:CS', 'step_role', 'plan:p1').key, condition: { name } },
      timestamp: '',
    });
    expect(reason(withCond('step_is'))).toBeUndefined();
    expect(reason(withCond('gone'))).toContain('not in the model');
    expect(reason(t('role:CS', 'step_role', 'plan:p1'))).toContain('requires a condition');
    expect(reason(withCondOn('assignee'))).toContain('not allowed');
  });
  function withCondOn(relation: string): Tuple {
    return {
      key: { ...t('user:1', relation, 'role:CS').key, condition: { name: 'step_is' } },
      timestamp: '',
    };
  }
  test('model without metadata only checks type and relation', () => {
    const old: AuthorizationModel = {
      ...model,
      type_definitions: model.type_definitions.map((d) => ({ ...d, metadata: undefined })),
    };
    expect(orphanReason(t('user:1', 'whatever', 'role:CS'), old)).toContain('not defined');
    expect(orphanReason(t('user:1', 'assignee', 'role:CS'), old)).toBeUndefined();
  });
});

describe('planTupleUpdate', () => {
  const base = { user: 'user:1', relation: 'assignee', object: 'role:CS' };
  test('nothing changed', () => {
    expect(planTupleUpdate(base, { ...base })).toEqual([]);
  });
  test('changed key is one atomic step', () => {
    const next = { ...base, user: 'user:2' };
    expect(planTupleUpdate(base, next)).toEqual([{ deletes: [base], writes: [next] }]);
  });
  test('condition only change is delete then write', () => {
    const old = { ...base, condition: { name: 'step_is', context: { step_no: 1 } } };
    const next = { ...base, condition: { name: 'step_is', context: { step_no: 2 } } };
    expect(planTupleUpdate(old, next)).toEqual([{ deletes: [base] }, { writes: [next] }]);
  });
  test('context key order does not count as a change', () => {
    const a = { ...base, condition: { name: 'c', context: { a: 1, b: 2 } } };
    const b = { ...base, condition: { name: 'c', context: { b: 2, a: 1 } } };
    expect(planTupleUpdate(a, b)).toEqual([]);
  });
});

describe('buildWriteBody', () => {
  const key = { user: 'user:1', relation: 'assignee', object: 'role:CS' };
  test('writes carry the model id, deletes drop the condition', () => {
    const body = buildWriteBody(
      { deletes: [{ ...key, condition: { name: 'x' } }], writes: [key] },
      'm1'
    );
    expect(body).toEqual({
      deletes: { tuple_keys: [key] },
      writes: { tuple_keys: [key] },
      authorization_model_id: 'm1',
    });
  });
  test('delete-only has no model id', () => {
    expect(buildWriteBody({ deletes: [key] }, 'm1')).toEqual({ deletes: { tuple_keys: [key] } });
  });
});

describe('scanTuples orphans', () => {
  const page: ReadPage = {
    tuples: [t('u:1', 'a', 'module:ok'), t('u:1', 'a', 'module:old')],
  };
  const read = async () => page;
  const isValid = (x: Tuple) => x.key.object !== 'module:old';
  test('drops orphans and counts them', async () => {
    const res = await scanTuples(read, { type: 'module' }, { target: 10, maxScan: 100, isValid });
    expect(res.tuples.map((x) => x.key.object)).toEqual(['module:ok']);
    expect(res.orphans).toBe(1);
  });
  test('keeps orphans when asked', async () => {
    const res = await scanTuples(
      read,
      { type: 'module' },
      { target: 10, maxScan: 100, isValid, includeOrphans: true }
    );
    expect(res.tuples).toHaveLength(2);
    expect(res.orphans).toBe(1);
  });
});
