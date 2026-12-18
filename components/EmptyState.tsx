export default function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-8 py-10 text-center">
      <p className="tp-body font-bold text-[#3a3f3b]">{title}</p>
      <p className="tp-caption mt-1 font-normal text-[#8f9993]">{body}</p>
    </div>
  );
}
