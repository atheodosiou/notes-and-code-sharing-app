import type { Me } from '@notes/shared';

/** First letters of the first and last name; the email's first letter without a name. */
export function initials(name: string | null, email: string): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  const picked = words.length > 1 ? [words[0]!, words[words.length - 1]!] : words;
  return (picked.map((w) => [...w][0]).join('') || email.slice(0, 1)).toLocaleUpperCase();
}

export function Avatar({ me, size = 28 }: { me: Me; size?: number }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.4) };
  if (me.image) return <img className="avatar" src={me.image} alt="" style={style} />;
  return (
    <span className="avatar" style={style} aria-hidden>
      {initials(me.name, me.email)}
    </span>
  );
}
