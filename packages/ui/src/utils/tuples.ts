import type { AuthorizationModel, Tuple, TupleKey } from '@openfga-admin/shared';

export type SubjectKind = 'user' | 'userset' | 'wildcard';

/** Types shown first in the type tabs (when the model has them). */
const PRIORITY_TYPES = ['role', 'module'];

export interface TupleSearch {
  type?: string;
  user?: string;
  relation?: string;
  /** Object id without the type prefix. Exact match: the Read API has no prefix search. */
  objectId?: string;
}

export interface ReadPage {
  tuples: Tuple[];
  continuation_token?: string;
}

export interface ScanResult {
  tuples: Tuple[];
  next?: string;
  scanned: number;
  /** Matching tuples that are not valid for the current model. */
  orphans: number;
}

export interface WriteStep {
  writes?: TupleKey[];
  deletes?: TupleKey[];
}

/** `7c9e…` -> `user:7c9e…`. Anything that already has a type prefix is kept as typed. */
export function normalizeUser(input: string, defaultType = 'user'): string {
  const value = input.trim();
  if (!value) return '';
  return value.includes(':') ? value : `${defaultType}:${value}`;
}

export function subjectKind(subject: string): SubjectKind {
  if (subject.endsWith(':*')) return 'wildcard';
  if (subject.includes('#')) return 'userset';
  return 'user';
}

export function typeOf(ref: string): string {
  const idx = ref.indexOf(':');
  return idx === -1 ? ref : ref.slice(0, idx);
}

export function idOf(ref: string): string {
  const idx = ref.indexOf(':');
  const rest = idx === -1 ? '' : ref.slice(idx + 1);
  const hash = rest.indexOf('#');
  return hash === -1 ? rest : rest.slice(0, hash);
}

/** Priority types first, the rest in model order. */
export function orderTypes(types: string[]): string[] {
  const first = PRIORITY_TYPES.filter((t) => types.includes(t));
  return [...first, ...types.filter((t) => !first.includes(t))];
}

export function groupByType(tuples: Tuple[]): { type: string; tuples: Tuple[] }[] {
  const map = new Map<string, Tuple[]>();
  for (const tuple of tuples) {
    const type = typeOf(tuple.key.object);
    map.set(type, [...(map.get(type) ?? []), tuple]);
  }
  return orderTypes([...map.keys()]).map((type) => ({ type, tuples: map.get(type) ?? [] }));
}

export function relationsOfType(model: AuthorizationModel | undefined, type: string): string[] {
  const def = model?.type_definitions?.find((t) => t.type === type);
  return def?.relations ? Object.keys(def.relations) : [];
}

/** Subject suggestions (`user:`, `user:*`, `role:#assignee`) allowed by the model for a relation. */
export function subjectHints(
  model: AuthorizationModel | undefined,
  type: string,
  relation?: string
): string[] {
  const def = model?.type_definitions?.find((t) => t.type === type);
  const relations = relation ? [relation] : Object.keys(def?.metadata?.relations ?? {});
  const hints = new Set<string>();
  for (const rel of relations) {
    for (const ref of def?.metadata?.relations?.[rel]?.directly_related_user_types ?? []) {
      if (ref.wildcard) hints.add(`${ref.type}:*`);
      else if (ref.relation) hints.add(`${ref.type}:#${ref.relation}`);
      else hints.add(`${ref.type}:`);
    }
  }
  return [...hints];
}

/**
 * Body for the Read API. Server side filtering is only possible with a full object,
 * or with an object type plus a user. Otherwise there is no tuple_key and the caller
 * has to filter the pages with `matchesSearch`.
 */
export function buildReadBody(search: TupleSearch): { tuple_key?: Record<string, string> } {
  const { type, user, relation, objectId } = search;
  if (type && objectId) {
    return {
      tuple_key: {
        object: `${type}:${objectId}`,
        ...(user ? { user } : {}),
        ...(relation ? { relation } : {}),
      },
    };
  }
  if (type && user) {
    return {
      tuple_key: { object: `${type}:`, user, ...(relation ? { relation } : {}) },
    };
  }
  return {};
}

export function matchesSearch(tuple: Tuple, search: TupleSearch): boolean {
  const { key } = tuple;
  if (search.type && typeOf(key.object) !== search.type) return false;
  if (search.objectId && idOf(key.object) !== search.objectId) return false;
  if (search.user && key.user !== search.user) return false;
  if (search.relation && key.relation !== search.relation) return false;
  return true;
}

/**
 * Reads pages until `target` matching tuples are collected, the store is exhausted,
 * or `maxScan` tuples were looked at. Returns the continuation token so the caller
 * can resume, and `scanned` so the UI can say how much was looked at.
 */
export async function scanTuples(
  readPage: (body: Record<string, unknown>) => Promise<ReadPage>,
  search: TupleSearch,
  options: {
    target: number;
    maxScan: number;
    pageSize?: number;
    token?: string;
    /** Tells whether a tuple fits the current model. Orphans are dropped unless `includeOrphans`. */
    isValid?: (tuple: Tuple) => boolean;
    includeOrphans?: boolean;
  }
): Promise<ScanResult> {
  const pageSize = options.pageSize ?? 100;
  const baseBody = buildReadBody(search);
  const tuples: Tuple[] = [];
  let token = options.token;
  let scanned = 0;
  let orphans = 0;

  do {
    const page = await readPage({
      ...baseBody,
      page_size: pageSize,
      ...(token ? { continuation_token: token } : {}),
    });
    scanned += page.tuples.length;
    for (const t of page.tuples) {
      if (!matchesSearch(t, search)) continue;
      if (options.isValid && !options.isValid(t)) {
        orphans++;
        if (!options.includeOrphans) continue;
      }
      tuples.push(t);
    }
    token = page.continuation_token || undefined;
  } while (token && tuples.length < options.target && scanned < options.maxScan);

  return { tuples, next: token, scanned, orphans };
}

/** Why a tuple does not fit the model, or undefined when it does. */
export function orphanReason(tuple: Tuple, model: AuthorizationModel): string | undefined {
  const { user, relation, object, condition } = tuple.key;
  const defs = model.type_definitions ?? [];
  const objType = typeOf(object);
  const def = defs.find((d) => d.type === objType);
  if (!def) return `Type "${objType}" is not in the model`;
  if (!def.relations?.[relation]) return `Relation "${relation}" is not defined on "${objType}"`;

  const subjectType = typeOf(user);
  if (!defs.some((d) => d.type === subjectType)) {
    return `Subject type "${subjectType}" is not in the model`;
  }

  const relationMeta = def.metadata?.relations;
  let matching: { condition?: string }[] = [];
  if (relationMeta) {
    const refs = relationMeta[relation]?.directly_related_user_types ?? [];
    if (refs.length === 0) return `Relation "${relation}" does not accept direct tuples`;
    const kind = subjectKind(user);
    const userset = user.split('#')[1];
    matching = refs.filter(
      (r) =>
        r.type === subjectType &&
        (kind === 'wildcard'
          ? !!r.wildcard
          : kind === 'userset'
            ? r.relation === userset
            : !r.relation && !r.wildcard)
    );
    if (matching.length === 0) return `"${user}" is not an allowed subject for "${relation}"`;
  }

  if (condition) {
    if (!model.conditions?.[condition.name]) {
      return `Condition "${condition.name}" is not in the model`;
    }
    if (relationMeta && !matching.some((r) => r.condition === condition.name)) {
      return `Condition "${condition.name}" is not allowed for "${relation}"`;
    }
  } else if (matching.length > 0 && matching.every((r) => r.condition)) {
    return `"${relation}" requires a condition`;
  }
  return undefined;
}

function stripCondition(key: TupleKey): TupleKey {
  return { user: key.user, relation: key.relation, object: key.object };
}

function sortedJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${sortedJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function sameCondition(a?: TupleKey['condition'], b?: TupleKey['condition']): boolean {
  if (!a || !b) return !a && !b;
  return a.name === b.name && sortedJson(a.context ?? {}) === sortedJson(b.context ?? {});
}

/**
 * OpenFGA has no update. A changed key is one atomic request (delete old + write new).
 * An unchanged key can not be in writes and deletes together (and a duplicate key is
 * rejected even with another condition), so a condition-only change is delete, then write.
 */
export function planTupleUpdate(oldKey: TupleKey, newKey: TupleKey): WriteStep[] {
  const sameKey =
    oldKey.user === newKey.user &&
    oldKey.relation === newKey.relation &&
    oldKey.object === newKey.object;
  if (sameKey && sameCondition(oldKey.condition, newKey.condition)) return [];
  const deletes = [stripCondition(oldKey)];
  return sameKey ? [{ deletes }, { writes: [newKey] }] : [{ deletes, writes: [newKey] }];
}

export function buildWriteBody(step: WriteStep, modelId?: string): Record<string, unknown> {
  return {
    ...(step.deletes?.length ? { deletes: { tuple_keys: step.deletes.map(stripCondition) } } : {}),
    ...(step.writes?.length
      ? {
          writes: { tuple_keys: step.writes },
          ...(modelId ? { authorization_model_id: modelId } : {}),
        }
      : {}),
  };
}
