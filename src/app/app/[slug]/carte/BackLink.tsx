import { ChevronLeft } from "lucide-react";
import Link from "next/link";

/** Back to the menu, at the top of its pages. */
export function BackLink({ slug, anchor = "" }: { slug: string; anchor?: string }) {
  return (
    <Link
      href={`/app/${slug}/carte${anchor && `#${anchor}`}`}
      className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-muted underline-offset-4 hover:text-ink hover:underline"
    >
      <ChevronLeft aria-hidden="true" className="size-4" />
      Ma carte
    </Link>
  );
}
