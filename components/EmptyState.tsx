export default function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-8 py-10 text-center">
      <p className="text-[15px] font-semibold text-[var(--fg)]">{title}</p>
      <p className="mt-1 text-[14px] leading-[1.5] text-[var(--fg-2)]">{body}</p>
      {action && (
        <button onClick={action.onClick} className="mt-4 bg-[var(--fg)] px-5 py-2.5 text-[14px] font-semibold text-[var(--color-paper)]">
          {action.label}
        </button>
      )}
    </div>
  );
}
