import { customerFiltersFromParams } from '../customer-search';
import { canonicalJobSearchParams } from '../jobs/job-search';
import type { CurrentUser } from '../services/api';
import { resolveIdentityTitle } from './navigation-model';
import {
  getRouteIdentity,
  parentChain,
  resolveParentPath,
  routePathForIdentity,
  type RouteId,
  type RouteMatch,
} from './route-identity';
import { contextReturnHref, type ValidContextReturn } from './context-return';

export type BreadcrumbItem = {
  id: RouteId;
  label: string;
  to: string | null;
  isCurrent: boolean;
};

export type AncestorLabels = Partial<Record<RouteId, string>>;

export type HierarchyParent = {
  id: RouteId;
  to: string;
  label: string;
};

export type ReturnTarget = {
  to: string;
  label: string;
};

function ancestorLabel(
  id: RouteId,
  role: CurrentUser['role'],
  ancestorLabels: AncestorLabels,
): string {
  const override = ancestorLabels[id];
  if (typeof override === 'string' && override.trim() !== '') return override;
  return resolveIdentityTitle(getRouteIdentity(id), role);
}

/**
 * Hierarchy breadcrumb chain, root → current. Empty for roots (no decorative
 * crumbs) and unknown matches. Current item uses the resolved effective
 * title; ancestors use static titles unless the page supplied a plain-string
 * ancestor label. URLs derive from routePathForIdentity (param-aware).
 */
export function buildBreadcrumb(
  match: RouteMatch | null,
  effectiveTitle: string,
  ancestorLabels: AncestorLabels,
  role: CurrentUser['role'],
): BreadcrumbItem[] {
  if (!match) return [];
  const chain = parentChain(match.identity.id);
  if (chain.length <= 1) return [];
  const rootFirst = [...chain].reverse();
  return rootFirst.map((id) => {
    const isCurrent = id === match.identity.id;
    if (isCurrent) {
      return { id, label: effectiveTitle, to: null, isCurrent: true };
    }
    return {
      id,
      label: ancestorLabel(id, role, ancestorLabels),
      to: routePathForIdentity(id, match.params),
      isCurrent: false,
    };
  });
}

/**
 * Deterministic hierarchy parent for nested routes. Null on roots and when
 * the parent URL cannot be resolved from current params.
 */
export function resolveHierarchyParent(
  match: RouteMatch | null,
  ancestorLabels: AncestorLabels,
  role: CurrentUser['role'],
): HierarchyParent | null {
  if (!match || !match.identity.parentId) return null;
  const to = resolveParentPath(match.identity, match.params);
  if (!to) return null;
  return {
    id: match.identity.parentId,
    to,
    label: ancestorLabel(match.identity.parentId, role, ancestorLabels),
  };
}

// Only known destinations take a Turkish suffix. A dynamic ancestor name
// stays intact, including any punctuation supplied in the record.
export function returnLabel(id: string | undefined, label: string): string {
  switch (id) {
    case 'calendar': return 'Takvime dön';
    case 'interventions': return 'Müdahale Merkezine dön';
    case 'jobs': return label === 'İşlerim' ? 'İşlerime dön' : 'İşlere dön';
    case 'reports': return 'Raporlara dön';
    case 'customers': return 'Müşterilere dön';
    case 'duplicateCustomers': return 'Olası yinelenenlere dön';
    case 'customerDetail': return label + ' · Müşteri kaydına dön';
    default: return label + ' sayfasına dön';
  }
}

function contextLabelFor(
  context: ValidContextReturn,
  role: CurrentUser['role'],
): { id: RouteId; label: string } {
  // validateContextReturn guarantees a known identity id.
  const id = context.identityId as RouteId;
  return { id, label: resolveIdentityTitle(getRouteIdentity(id), role) };
}

export type ResolvedReturn = {
  returnTarget: ReturnTarget | null;
  showContextControl: boolean;
  desktopContextLabel: string | null;
};

/**
 * Final return-target resolution: valid context return overrides a nested
 * route's deterministic hierarchy return; otherwise the hierarchy fallback
 * applies. Root routes (hierarchy === null) never produce return navigation —
 * not even with a syntactically valid known context — so context can never
 * manufacture return chrome on a root. Desktop control appears only when
 * the context changes the path or returns to a distinct list selection.
 */
export function resolveReturnTarget(
  hierarchy: HierarchyParent | null,
  context: ValidContextReturn | null,
  role: CurrentUser['role'],
  destination?: RouteId,
): ResolvedReturn {
  if (!hierarchy) {
    return { returnTarget: null, showContextControl: false, desktopContextLabel: null };
  }
  if (!context) {
    return { returnTarget: { to: hierarchy.to, label: hierarchy.label }, showContextControl: false, desktopContextLabel: null };
  }
  const hierarchyPathname = hierarchy.to.split(/[?#]/)[0] ?? hierarchy.to;
  if (context.pathname !== hierarchyPathname) {
    const { id, label } = contextLabelFor(context, role);
    return {
      returnTarget: { to: contextReturnHref(context), label },
      showContextControl: true,
      desktopContextLabel: returnLabel(id, label),
    };
  }
  // A validated, non-default list is a distinct destination from its root.
  if (context.search && ((destination === 'customerDetail' && context.identityId === 'customers')
    || (destination === 'jobDetail' && context.identityId === 'jobs'))) {
    const params = new URLSearchParams(context.search);
    let filtered: boolean;
    let hasPosition: boolean;
    let board = false;
    if (context.identityId === 'jobs') {
      const query = canonicalJobSearchParams(params);
      if (role === 'STAFF') query.delete('assignedTo');
      board = query.get('view') === 'board';
      hasPosition = query.has('offset') || board;
      query.delete('offset');
      query.delete('view');
      filtered = query.size > 0;
    } else {
      const { offset, limit: _limit, ...filters } = customerFiltersFromParams(params);
      hasPosition = Boolean(offset);
      filtered = Object.keys(filters).length > 0;
    }
    if (filtered || hasPosition) {
      const label = board ? (filtered ? 'Filtreli panoya dön' : 'Panoya dön')
        : filtered ? 'Filtreli listeye dön' : 'Listeye dön';
      return { returnTarget: { to: contextReturnHref(context), label }, showContextControl: true, desktopContextLabel: label };
    }
  }
  // Redundant context (same destination): preserve query for mobile return
  // but suppress the desktop control; label stays hierarchy.
  const contextHref = contextReturnHref(context);
  const to = contextHref !== hierarchy.to ? contextHref : hierarchy.to;
  return { returnTarget: { to, label: hierarchy.label }, showContextControl: false, desktopContextLabel: null };
}
