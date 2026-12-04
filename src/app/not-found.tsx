import type { Metadata } from "next";
import { NotFoundView } from "@/components/layout/NotFoundView";

export const metadata: Metadata = { title: "찾을 수 없는 화면" };

export default function NotFound() {
  return (
    <main id="main">
      <NotFoundView fullHeight />
    </main>
  );
}
