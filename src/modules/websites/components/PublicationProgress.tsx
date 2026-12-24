"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";

/** Follows a publication until the website shows it (or fails), then refreshes the page around it. */
export function PublicationProgress({ statusUrl, children }: { statusUrl: string; children: ReactNode }) {
  const router = useRouter();
  useEffect(() => {
    let timer = 0;
    const check = async () => {
      const status = await fetch(statusUrl, { cache: "no-store" })
        .then((res) => res.json() as Promise<{ status?: string }>)
        .catch(() => null);
      if (status?.status && status.status !== "building") router.refresh();
      timer = window.setTimeout(check, 6000);
    };
    timer = window.setTimeout(check, 4000);
    return () => window.clearTimeout(timer);
  }, [statusUrl, router]);
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-sm text-warn-ink"
    >
      <LoaderCircle aria-hidden="true" className="size-5 shrink-0 animate-spin motion-reduce:animate-none" />
      <p>
        <strong className="font-semibold">Mise en ligne en cours.</strong> {children}
      </p>
    </div>
  );
}
