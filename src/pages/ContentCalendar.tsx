import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { api } from '../services/api';
import type { ScheduledPost } from '../types';
import { statusColorText } from '../utils/format';

export function ContentCalendar() {
  const [posts, setPosts] = useState<ScheduledPost[]>([]);
  const [view, setView] = useState<'month' | 'week'>('month');
  const [cursor, setCursor] = useState(() => new Date());

  useEffect(() => {
    api.get<ScheduledPost[]>('/api/posts').then(setPosts).catch(() => undefined);
  }, []);

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDay = new Date(year, month, 1);
  const startWeekday = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const monthDays: Array<Date | null> = [];
  for (let i = 0; i < startWeekday; i++) monthDays.push(null);
  for (let d = 1; d <= daysInMonth; d++) monthDays.push(new Date(year, month, d));

  const startOfWeek = new Date(cursor);
  startOfWeek.setDate(cursor.getDate() - cursor.getDay());
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const dt = new Date(startOfWeek);
    dt.setDate(startOfWeek.getDate() + i);
    return dt;
  });

  function postsForDate(dt: Date): ScheduledPost[] {
    const key = dt.toISOString().slice(0, 10);
    return posts.filter((p) => p.scheduledAt.slice(0, 10) === key);
  }

  function shift(dir: -1 | 1) {
    const next = new Date(cursor);
    if (view === 'month') next.setMonth(cursor.getMonth() + dir);
    else next.setDate(cursor.getDate() + dir * 7);
    setCursor(next);
  }

  const cells = view === 'month' ? monthDays : weekDays;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F4F7]">Content calendar</h2>
          <p className="mt-1 text-sm text-[#A1A1B2]">Inspect scheduled, published, and failed clip releases by day.</p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center rounded-lg border border-[#252532] bg-[#121218] p-1">
            {(['month', 'week'] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                  view === v ? 'bg-[#191922] text-[#F4F4F7]' : 'text-[#A1A1B2]'
                }`}
              >
                {v}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-md border border-[#252532] bg-[#121218] p-1">
            <button onClick={() => shift(-1)} className="p-1.5 text-[#A1A1B2] hover:text-[#F4F4F7] cursor-pointer">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[130px] text-center text-xs font-medium text-[#F4F4F7]">
              {cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
            </span>
            <button onClick={() => shift(1)} className="p-1.5 text-[#A1A1B2] hover:text-[#F4F4F7] cursor-pointer">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <section className="overflow-hidden rounded-lg border border-[#252532] bg-[#121218]">
        <div className="grid grid-cols-7 border-b border-[#252532] text-center text-xs font-medium text-[#717182]">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
            <div key={d} className="py-2.5">
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 divide-x divide-y divide-[#252532]">
          {cells.map((dt, idx) => {
            if (!dt) return <div key={`empty_${idx}`} className="min-h-[112px] bg-[#0E0E14]" />;
            const items = postsForDate(dt);
            const isToday = dt.toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10);
            return (
              <div key={dt.toISOString()} className={`min-h-[112px] p-2 ${isToday ? 'bg-[#8B5CF6]/5' : ''}`}>
                <div className={`font-mono text-xs tabular-nums ${isToday ? 'font-bold text-[#C4B5FD]' : 'text-[#717182]'}`}>
                  {dt.getDate()}
                </div>
                <div className="mt-1.5 space-y-1">
                  {items.map((p) => (
                    <div key={p.id} className="rounded border border-[#252532] bg-[#191922] px-1.5 py-1 text-[11px]">
                      <div className="truncate font-medium text-[#F4F4F7]">{p.title}</div>
                      <div className={`capitalize ${statusColorText(p.status)}`}>{p.status}</div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
