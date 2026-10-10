import { Skeleton } from "@/components/skeleton";

export default function PlanejamentoLoading() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 md:gap-7 md:p-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Skeleton className="h-10 w-56 rounded-lg" />
          <Skeleton className="mt-2 h-4 w-80 rounded-full" />
        </div>
        <Skeleton className="h-9 w-32 rounded-lg" />
      </div>

      <div className="flex flex-col gap-2.5">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className="flex items-center gap-4 rounded-[26px] bg-card px-5 py-4"
          >
            <div className="flex-1">
              <Skeleton className="h-4 w-44 rounded-full" />
              <Skeleton className="mt-2 h-3 w-32 rounded-full" />
            </div>
            <Skeleton className="h-8 w-28 rounded-lg" />
            <Skeleton className="size-8 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
