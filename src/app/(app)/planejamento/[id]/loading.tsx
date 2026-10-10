import { Skeleton } from "@/components/skeleton";

export default function PlanejamentoDetailLoading() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 md:gap-7 md:p-8">
      <Skeleton className="h-8 w-28 rounded-lg" />
      <div>
        <Skeleton className="h-10 w-64 rounded-lg" />
        <Skeleton className="mt-2 h-4 w-72 rounded-full" />
      </div>
      <Skeleton className="h-[72px] w-full rounded-[26px]" />
      <Skeleton className="h-[220px] w-full rounded-[26px]" />
      <div className="flex flex-col gap-2.5">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-[68px] w-full rounded-[26px]" />
        ))}
      </div>
    </div>
  );
}
