import Icon from './Icon';

interface Requirement {
  ok: boolean;
  label: string;
}

/** A live checklist: each line is a red cross until it is met, then a green check. */
export default function Requirements({ items }: { items: Requirement[] }) {
  return (
    <ul className="requirements" aria-label="Requirements">
      {items.map((item) => (
        <li key={item.label} className={item.ok ? 'met' : 'unmet'}>
          <Icon name={item.ok ? 'check' : 'x'} size={16} />
          <span>{item.label}</span>
          <span className="sr-only">{item.ok ? ' (done)' : ' (not done yet)'}</span>
        </li>
      ))}
    </ul>
  );
}
