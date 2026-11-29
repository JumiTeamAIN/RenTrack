import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, Package, Search, Sparkles } from 'lucide-react';
import { searchLostFoundWithAI, type AISearchMatch } from '../lib/aiClient';
import { getFriendlyErrorMessage } from '../lib/firebase';
import type {
  GuestClaimReport,
  HotelProperty,
  LostFoundItem,
  NavTab,
  PackageRecord,
  UserRole,
} from '../types';
import { PrivateImage } from './PrivateImage';

interface SearchViewProps {
  hotel: HotelProperty;
  effectiveRole: UserRole;
  packages: PackageRecord[];
  lostFound: LostFoundItem[];
  claims: GuestClaimReport[];
  initialQuery: string;
  simulateOutage: boolean;
  onNavigate: (tab: NavTab) => void;
}

const EXAMPLE_QUERIES = [
  'Black wireless headphones found in the lobby',
  'Prescription glasses with brown tortoiseshell frames',
  'A blue jacket found near the restaurant',
];

export const SearchView: React.FC<SearchViewProps> = ({
  hotel,
  effectiveRole,
  packages,
  lostFound,
  claims,
  initialQuery,
  simulateOutage,
  onNavigate,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [aiSearching, setAiSearching] = useState(false);
  const [aiMatches, setAiMatches] = useState<AISearchMatch[]>([]);
  const [aiDisclaimer, setAiDisclaimer] = useState<string | null>(null);
  const [aiFallbackNote, setAiFallbackNote] = useState<string | null>(null);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
    }
  }, [initialQuery]);

  const keywordMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return { packages: [], lostFound: [], claims: [] };
    }
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2);

    const matchedPackages = packages.filter((p) => {
      const hay = [
        p.recipientName,
        p.trackingNumber,
        p.packageCode,
        p.roomNumber,
        p.carrier,
        p.senderOrMerchant,
        p.storageLocationName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q) || (tokens.length > 0 && tokens.every((t) => hay.includes(t)));
    });

    const matchedItems = lostFound.filter((item) => {
      const hay = [
        item.itemCode,
        item.itemType,
        item.category,
        item.color,
        item.brand,
        item.description,
        item.locationFound,
        item.roomNumber,
        item.storageLocationName,
        ...item.keywords,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q) || (tokens.length > 0 && tokens.some((t) => hay.includes(t)));
    });

    const matchedClaims = claims.filter((c) => {
      const hay = [c.guestName, c.itemDescription, c.suspectedLocation]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q) || (tokens.length > 0 && tokens.every((t) => hay.includes(t)));
    });

    return {
      packages: matchedPackages,
      lostFound: matchedItems,
      claims: matchedClaims,
    };
  }, [query, packages, lostFound, claims]);

  const runNaturalLanguageSearch = async (searchText?: string) => {
    const q = (searchText ?? query).trim();
    if (q.length < 2) return;
    if (searchText) setQuery(searchText);

    setAiSearching(true);
    setAiFallbackNote(null);
    setAiDisclaimer(null);
    try {
      const res = await searchLostFoundWithAI({
        hotel,
        query: q,
        simulateOutage,
        candidates: lostFound.map((i) => ({
          id: i.id,
          itemCode: i.itemCode,
          category: i.category,
          itemType: i.itemType,
          color: i.color,
          brand: i.brand,
          description: i.description,
          locationFound: i.locationFound,
          dateFound: i.dateFound,
          keywords: i.keywords,
        })),
      });
      setAiMatches(res.matches);
      setAiDisclaimer(res.disclaimer);
    } catch (err) {
      setAiMatches([]);
      setAiFallbackNote(
        getFriendlyErrorMessage(err, 'AI search unavailable. Showing standard keyword results below.')
      );
    } finally {
      setAiSearching(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 font-display">
          Universal Inventory Search
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Search across packages, lost &amp; found items, and guest claim reports within {hotel.name}.
        </p>
      </div>

      {/* Search Form */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runNaturalLanguageSearch();
          }}
          className="flex flex-col sm:flex-row gap-3"
        >
          <div className="relative flex-1">
            <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, tracking #, or natural description (e.g. 'black headphones found last week')"
              className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[48px]"
            />
          </div>
          <button
            type="submit"
            disabled={aiSearching || query.trim().length < 2}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 min-h-[48px] whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4 text-teal-400" />
            <span>{aiSearching ? 'Matching...' : 'AI-Assisted Match'}</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500">Try natural search:</span>
          {EXAMPLE_QUERIES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => void runNaturalLanguageSearch(ex)}
              className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors"
            >
              {ex}
            </button>
          ))}
        </div>

        {aiFallbackNote && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{aiFallbackNote}</span>
          </div>
        )}
      </div>

      {/* AI-Assisted Suggestions */}
      {aiMatches.length > 0 && (
        <section className="space-y-3">
          <div className="rounded-xl bg-teal-50 border border-teal-200 px-4 py-3 text-xs text-teal-900">
            <strong>Assistive Match Suggestions:</strong>{' '}
            {aiDisclaimer ||
              'AI matches are suggestions only and never confirm ownership. Staff must verify identity before release.'}
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {aiMatches.map((m) => {
              const item = lostFound.find((i) => i.id === m.id);
              if (!item) return null;
              const hidePhoto = item.isSensitive && effectiveRole === 'associate';
              return (
                <div
                  key={item.id}
                  className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col"
                >
                  <PrivateImage
                    hotelId={hotel.id}
                    mediaId={item.mediaRefs?.[0]?.mediaId}
                    accessToken={item.mediaRefs?.[0]?.accessToken}
                    staticSamplePath={item.staticSamplePath}
                    restricted={hidePhoto}
                    alt={item.itemType}
                    className="w-full h-40 object-cover border-b border-slate-100"
                  />
                  <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono text-slate-500">{item.itemCode}</span>
                        <span className="font-semibold text-teal-700">
                          {m.matchStrength} Suggestion
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 mt-1">{item.itemType}</h3>
                      <p className="text-xs text-slate-600 mt-1">{m.matchReason}</p>
                    </div>
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                      <span className="text-slate-500">{item.storageLocationName}</span>
                      <button
                        type="button"
                        onClick={() => onNavigate('lost_found')}
                        className="font-semibold text-teal-700 hover:text-teal-800 inline-flex items-center gap-1"
                      >
                        <span>Inspect</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Conventional Database Results */}
      {query.trim().length > 0 && (
        <div className="grid lg:grid-cols-2 gap-6">
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-teal-700" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Matching Packages ({keywordMatches.packages.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('packages')}
                className="text-xs font-medium text-teal-700"
              >
                Open Packages
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {keywordMatches.packages.length === 0 ? (
                <div className="p-5 text-xs text-slate-500">No matching packages found.</div>
              ) : (
                keywordMatches.packages.map((p) => (
                  <div key={p.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {p.recipientName}
                      </div>
                      <div className="text-xs text-slate-500 font-mono truncate">
                        {p.packageCode} · {p.carrier} · {p.trackingNumber || 'No tracking'}
                      </div>
                      <div className="text-xs text-slate-500">{p.storageLocationName}</div>
                    </div>
                    <span className="text-xs font-semibold text-teal-700 shrink-0">{p.status}</span>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-[#0A192F]" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Keyword Lost &amp; Found ({keywordMatches.lostFound.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('lost_found')}
                className="text-xs font-medium text-teal-700"
              >
                Open Lost &amp; Found
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {keywordMatches.lostFound.length === 0 ? (
                <div className="p-5 text-xs text-slate-500">No matching found items.</div>
              ) : (
                keywordMatches.lostFound.map((i) => (
                  <div key={i.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {i.itemType}
                      </div>
                      <div className="text-xs text-slate-500">
                        {i.itemCode} · {i.category} · Found {i.dateFound} at {i.locationFound}
                      </div>
                      <div className="text-xs text-slate-500">{i.storageLocationName}</div>
                    </div>
                    <span className="text-xs font-semibold text-teal-700 shrink-0">{i.status}</span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
