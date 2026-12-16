import { formatNpr } from '../../../shared/calculations';

interface BarDatum {
  label: string;
  value: number;
  subLabel?: string;
}

export function BarChart({
  data,
  height = 200,
  emptyText = 'No sales data recorded yet.'
}: {
  data: BarDatum[];
  height?: number;
  emptyText?: string;
}) {
  if (!data || data.length === 0) {
    return (
      <div
        style={{
          height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-muted)',
          fontSize: '0.88rem'
        }}
      >
        {emptyText}
      </div>
    );
  }

  const maxVal = Math.max(1, ...data.map((d) => d.value));

  return (
    <div style={{ width: '100%', overflowX: 'auto' }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${data.length}, minmax(44px, 1fr))`,
          gap: 10,
          alignItems: 'end',
          height,
          paddingTop: 22,
          paddingBottom: 6
        }}
      >
        {data.map((item, idx) => {
          const pct = Math.max(4, Math.round((item.value / maxVal) * 100));
          return (
            <div
              key={`${item.label}-${idx}`}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                height: '100%',
                justifyContent: 'flex-end',
                gap: 5
              }}
              title={`${item.label}: ${formatNpr(item.value)}${item.subLabel ? ` (${item.subLabel})` : ''}`}
            >
              <span
                className="num"
                style={{
                  fontSize: '0.7rem',
                  color: 'var(--text-muted)',
                  whiteSpace: 'nowrap'
                }}
              >
                {item.value > 0 ? Math.round(item.value).toLocaleString() : '0'}
              </span>
              <div
                style={{
                  width: '100%',
                  maxWidth: 42,
                  height: `${Math.round((pct / 100) * (height - 62))}px`,
                  minHeight: item.value > 0 ? 8 : 3,
                  borderRadius: '6px 6px 2px 2px',
                  background: item.value > 0 ? 'var(--accent)' : 'var(--border)',
                  transition: 'height 0.2s ease'
                }}
              />
              <span
                style={{
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  color: 'var(--text-muted)',
                  whiteSpace: 'nowrap'
                }}
              >
                {item.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
