import { useEffect, useMemo, useState, type CSSProperties, type Dispatch, type SetStateAction } from 'react'
import { useTranslation } from 'react-i18next'
import { C, display, mono } from '../ui/tokens'
import Crown from '../ui/Crown'
import Avatar from '../ui/Avatar'
import ShareButton from '../ui/ShareButton'
import {
  getFavorites,
  getLeaderboard,
  getUser,
  toggleFavorite,
  type Favorite,
  type LbRow,
} from '../lib/api'
import terracesData from '../data/terraces-all.json'
import type { Terrace } from '../types'

const terraces = terracesData as Terrace[]
type Tab = 'barri' | 'terrace' | 'city' | 'friends'
type Picker = 'barri' | 'terrace' | null

// Which board the user is looking at. Lifted into App so it survives Boards unmounting
// (e.g. when you open a profile and hit Back) instead of snapping back to the default.
export type BoardsView = { tab: Tab; barri: string | null; terrace: { id: string; name: string } | null }
const DEFAULT_VIEW: BoardsView = { tab: 'city', barri: null, terrace: null }

const tabStyle = (active: boolean): CSSProperties => ({
  flex: '0 0 auto',
  maxWidth: 150,
  padding: '9px 15px',
  borderRadius: 11,
  fontFamily: "'Archivo', sans-serif",
  fontWeight: 800,
  fontSize: 13,
  border: `2px solid ${C.ink}`,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  background: active ? C.ink : C.cream,
  color: active ? C.sun : C.ink,
})

function rowStyleFor(crown: boolean, you: boolean): CSSProperties {
  const base: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '11px 13px',
    borderRadius: 13,
    cursor: 'pointer',
    textAlign: 'left',
    width: '100%',
    background: 'none',
  }
  if (crown) return { ...base, background: C.sun, border: `2.5px solid ${C.ink}` }
  if (you) return { ...base, border: `2px dashed ${C.ink}` }
  return { ...base, border: '2px solid transparent' }
}

export default function Boards({
  handle,
  avatar,
  token,
  view,
  setView,
  onUser,
  onOpenTerrace,
}: {
  handle: string
  avatar: string | null
  token: string | null
  view: BoardsView | null
  setView: Dispatch<SetStateAction<BoardsView | null>>
  onUser: (handle: string) => void
  onOpenTerrace: (id: string) => void
}) {
  const { t } = useTranslation()
  // Selection is owned by App (see `view`/`setView`); `null` means "not chosen yet" and lets
  // the default-barri effect below run once. `patch` updates just the fields that changed.
  const { tab, barri, terrace } = view ?? DEFAULT_VIEW
  const patch = (p: Partial<BoardsView>) => setView((prev) => ({ ...(prev ?? DEFAULT_VIEW), ...p }))
  const [picker, setPicker] = useState<Picker>(null)
  const [rows, setRows] = useState<LbRow[] | null>(null)
  // True when the weekly window was empty and we fell back to the all-time board, so a
  // quiet week never renders as a ghost town. Drives the banner and the week/all-time labels.
  const [allTime, setAllTime] = useState(false)
  const [favs, setFavs] = useState<Favorite[]>([])

  useEffect(() => {
    if (token) getFavorites(token).then(setFavs)
  }, [token])

  function openFav(f: Favorite) {
    if (f.kind === 'barri') patch({ barri: f.ref, tab: 'barri' })
    else patch({ terrace: { id: f.ref, name: f.label }, tab: 'terrace' })
  }

  const currentFav: Favorite | null =
    tab === 'barri' && barri
      ? { kind: 'barri', ref: barri, label: barri }
      : tab === 'terrace' && terrace
        ? { kind: 'terrace', ref: terrace.id, label: terrace.name }
        : null
  const isFav = !!currentFav && favs.some((f) => f.kind === currentFav.kind && f.ref === currentFav.ref)
  // The viewer holds this terrace's crown when they top its board: offer to dare friends to steal it.
  const iHold = tab === 'terrace' && !!terrace && !!rows && rows.length > 0 && (rows[0].displayName ?? 'hunter') === handle

  async function toggleCurrent() {
    if (!currentFav || !token) return
    const on = !isFav
    setFavs((prev) =>
      on ? [currentFav, ...prev] : prev.filter((f) => !(f.kind === currentFav.kind && f.ref === currentFav.ref)),
    )
    await toggleFavorite(token, { ...currentFav, on })
  }

  const barris = useMemo(() => {
    const set = new Set<string>()
    for (const t of terraces) if (t.barri) set.add(t.barri)
    return [...set].sort()
  }, [])

  // First time Boards is shown, default to the user's top barri. Skipped once any view exists
  // (a deep link, a manual pick, or a restored selection), and the `prev ??` guard drops the
  // result if the user picked a board while the fetch was in flight.
  useEffect(() => {
    if (!handle || view) return
    getUser(handle).then((u) => {
      setView((prev) => prev ?? (u?.topBarri ? { tab: 'barri', barri: u.topBarri, terrace: null } : DEFAULT_VIEW))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, view])

  useEffect(() => {
    if (tab === 'friends') return
    let scope: string
    let id: string | undefined
    if (tab === 'city') scope = 'city'
    else if (tab === 'barri') {
      if (!barri) return setRows([])
      scope = 'barri'
      id = barri
    } else {
      if (!terrace) return setRows([])
      scope = 'terrace'
      id = terrace.id
    }
    let alive = true
    setRows(null)
    setAllTime(false)
    ;(async () => {
      const week = await getLeaderboard(scope, id, 'week')
      if (!alive) return
      if (week.length > 0) {
        setRows(week)
        return
      }
      // Nobody checked in this week: fall back to the all-time board so the screen still
      // shows champions. Only flag `allTime` when there's actually history to show, else
      // let the genuine "no check-ins ever" empty state render.
      const all = await getLeaderboard(scope, id, 'all')
      if (!alive) return
      setRows(all)
      setAllTime(all.length > 0)
    })()
    return () => {
      alive = false
    }
  }, [tab, barri, terrace, token])

  const title =
    tab === 'city'
      ? t('boards.titleCity')
      : tab === 'barri'
        ? (barri ?? t('boards.titleBarri'))
        : tab === 'terrace'
          ? (terrace?.name ?? t('boards.titleBar'))
          : t('boards.titleFriends')

  return (
    <div style={{ animation: 'ombraSlideIn .3s both', padding: '16px 18px 20px' }}>
      <div style={display(30, { lineHeight: 0.9 })}>{t('boards.title')}</div>

      <div className="ombra-scroll" style={{ display: 'flex', gap: 8, overflowX: 'auto', margin: '20px -18px 0', padding: '0 18px 4px' }}>
        <button
          onClick={() => (barri && tab !== 'barri' ? patch({ tab: 'barri' }) : setPicker('barri'))}
          style={tabStyle(tab === 'barri')}
        >
          {tab === 'barri' && barri ? t('boards.barriPick', { barri }) : t('boards.myBarri')}
        </button>
        <button
          onClick={() => (terrace && tab !== 'terrace' ? patch({ tab: 'terrace' }) : setPicker('terrace'))}
          style={tabStyle(tab === 'terrace')}
        >
          {tab === 'terrace' && terrace ? t('boards.barPick', { name: terrace.name }) : t('boards.aBar')}
        </button>
        <button onClick={() => patch({ tab: 'city' })} style={tabStyle(tab === 'city')}>
          {t('boards.allBcn')}
        </button>
        <button onClick={() => patch({ tab: 'friends' })} style={tabStyle(tab === 'friends')}>
          {t('boards.friends')}
        </button>
        {favs.map((f) => {
          const active =
            (f.kind === 'barri' && tab === 'barri' && barri === f.ref) ||
            (f.kind === 'terrace' && tab === 'terrace' && terrace?.id === f.ref)
          return (
            <button key={f.kind + f.ref} onClick={() => openFav(f)} style={tabStyle(active)}>
              {f.kind === 'barri' ? '★ 🏘 ' : '★ 📍 '}
              {f.label}
            </button>
          )
        })}
      </div>

      <div style={{ marginTop: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        {tab === 'terrace' && terrace ? (
          <button
            onClick={() => onOpenTerrace(terrace.id)}
            aria-label={`Open ${terrace.name}`}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              minWidth: 0,
              background: 'none',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
              color: C.ink,
              ...display(20),
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
            <span style={{ flexShrink: 0, fontSize: 15 }}>↗</span>
          </button>
        ) : (
          <div style={{ ...display(20), overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
            {title}
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
          {iHold && terrace && (
            <ShareButton
              variant="compact"
              terraceId={terrace.id}
              terraceName={terrace.name}
              handle={handle}
              label={t('share.buttonBoards')}
            />
          )}
          {currentFav && (
            <button
              onClick={toggleCurrent}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                background: isFav ? C.sun : C.cream,
                border: `2px solid ${C.ink}`,
                borderRadius: 999,
                padding: '5px 11px',
                fontWeight: 800,
                fontSize: 12,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {isFav ? t('boards.saved') : t('boards.save')}
            </button>
          )}
          <div style={mono(10, { letterSpacing: '.1em', textTransform: 'uppercase', color: allTime ? C.muted : C.greenText })}>
            {t(allTime ? 'boards.liveTagAll' : 'boards.liveTag')}
          </div>
        </div>
      </div>

      {tab === 'friends' ? (
        <div style={{ textAlign: 'center', padding: '48px 20px', color: C.muted }}>
          <Crown size={44} fill={C.sun} stroke={C.ink} />
          <div style={{ ...display(20), color: C.ink, marginTop: 14 }}>{t('boards.friendsSoon')}</div>
          <div style={{ fontSize: 14, lineHeight: 1.4, marginTop: 8, maxWidth: 260, marginInline: 'auto' }}>
            {t('boards.friendsSoonBody')}
          </div>
        </div>
      ) : rows === null ? (
        <div style={mono(12, { color: C.muted, textAlign: 'center', marginTop: 24 })}>{t('common.loading')}</div>
      ) : rows.length === 0 ? (
        <div style={mono(12, { color: C.muted, textAlign: 'center', marginTop: 24 })}>
          {t('boards.noCheckins')}
        </div>
      ) : (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 7 }}>
          {allTime && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                background: C.sun,
                border: `2px solid ${C.ink}`,
                borderRadius: 12,
                padding: '10px 14px',
                marginBottom: 5,
              }}
            >
              <Crown size={20} fill={C.ink} />
              <div style={{ minWidth: 0 }}>
                <div style={display(14, { lineHeight: 1.05, color: C.ink })}>{t('boards.emptyWeekTitle')}</div>
                <div style={mono(10, { letterSpacing: '.08em', textTransform: 'uppercase', color: C.ink, marginTop: 3, opacity: 0.75 })}>
                  {t('boards.emptyWeekSub')}
                </div>
              </div>
            </div>
          )}
          {rows.map((r, i) => {
            const name = r.displayName ?? 'hunter'
            const you = name === handle
            return (
              <button key={i} onClick={() => onUser(name)} style={rowStyleFor(i === 0, you)}>
                <span style={{ width: 14, textAlign: 'center', ...display(14, { color: i === 0 ? C.ink : C.muted }) }}>
                  {i + 1}
                </span>
                <Avatar name={you ? handle : name} src={you ? avatar : r.avatarUrl} size={34} />
                <span style={{ flex: 1, lineHeight: 1.15, minWidth: 0 }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 800, fontSize: 14 }}>
                    {i === 0 && <Crown size={15} fill={C.ink} />}
                    {you ? t('boards.you', { handle }) : t('boards.handle', { name })}
                  </span>
                  <span style={{ display: 'block', fontSize: 11, color: C.muted2 }}>
                    {t(allTime ? 'boards.checkinsAll' : 'boards.checkinsWeek', { count: r.checkins })}
                  </span>
                </span>
                <span style={display(16)}>{r.points}</span>
              </button>
            )
          })}
        </div>
      )}

      {picker === 'barri' && (
        <PickerSheet
          title={t('boards.pickBarri')}
          placeholder={t('boards.searchBarri')}
          items={barris.map((b) => ({ key: b, primary: b }))}
          onPick={(k) => {
            patch({ barri: k, tab: 'barri' })
            setPicker(null)
          }}
          onClose={() => setPicker(null)}
        />
      )}
      {picker === 'terrace' && (
        <PickerSheet
          title={t('boards.findBar')}
          placeholder={t('boards.searchBar')}
          items={terraces.map((tr) => ({
            key: tr.id,
            primary: tr.name,
            secondary: `${tr.barri ?? t('common.barcelona')}${tr.address ? ` · ${tr.address}` : ''}`,
          }))}
          onPick={(id, primary) => {
            patch({ terrace: { id, name: primary }, tab: 'terrace' })
            setPicker(null)
          }}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  )
}

interface PickerItem {
  key: string
  primary: string
  secondary?: string
}

function PickerSheet({
  title,
  placeholder,
  items,
  onPick,
  onClose,
}: {
  title: string
  placeholder: string
  items: PickerItem[]
  onPick: (key: string, primary: string) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    const filtered = s
      ? items.filter((it) => it.primary.toLowerCase().includes(s) || (it.secondary ?? '').toLowerCase().includes(s))
      : items
    return filtered.slice(0, 50)
  }, [q, items])

  // Pin the sheet to the visible viewport so the results list stays above the on-screen
  // keyboard (iOS doesn't shrink a fixed inset:0 element when the keyboard opens).
  const [vp, setVp] = useState<{ top: number; height: number } | null>(null)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () => setVp({ top: vv.offsetTop, height: vv.height })
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [])

  return (
    <div
      style={{
        position: 'fixed',
        left: 0,
        right: 0,
        top: vp ? vp.top : 0,
        height: vp ? vp.height : '100%',
        background: C.cream,
        zIndex: 2000,
        display: 'flex',
        flexDirection: 'column',
        padding: 'max(52px, calc(env(safe-area-inset-top) + 36px)) 18px 18px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <button onClick={onClose} style={{ background: 'none', border: 'none', ...display(22), cursor: 'pointer' }}>
          ←
        </button>
        <div style={display(22)}>{title}</div>
      </div>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={placeholder}
        autoFocus
        style={{
          marginTop: 14,
          width: '100%',
          background: '#fff',
          border: `2.5px solid ${C.ink}`,
          borderRadius: 12,
          padding: '13px 15px',
          fontSize: 16,
          fontWeight: 700,
          outline: 'none',
          boxShadow: `4px 4px 0 ${C.ink}`,
        }}
      />
      <div className="ombra-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', marginTop: 14, display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 8 }}>
        {list.length === 0 && <div style={mono(12, { color: C.muted })}>{t('boards.nothingFound')}</div>}
        {list.map((it) => (
          <button
            key={it.key}
            onClick={() => onPick(it.key, it.primary)}
            style={{
              textAlign: 'left',
              background: C.cream,
              border: `2px solid ${C.ink}`,
              borderRadius: 12,
              padding: '11px 14px',
              cursor: 'pointer',
            }}
          >
            <div style={{ fontWeight: 800, fontSize: 14 }}>{it.primary}</div>
            {it.secondary && <div style={mono(11, { color: C.muted2 })}>{it.secondary}</div>}
          </button>
        ))}
      </div>
    </div>
  )
}
