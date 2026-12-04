// 링크 종류 아이콘 (C6) — lucide만 쓴다. 브랜드 로고 대신 뜻이 같은 일반 아이콘.
import { CirclePlay, FileText, FolderOpen, GitBranch, Link2, NotebookText, PenTool, Presentation, Sheet } from "lucide-react";
import type { LinkKind } from "@/domain/types";

const ICONS = {
  gdrive: FolderOpen,
  gdocs: FileText,
  gslides: Presentation,
  gsheets: Sheet,
  figma: PenTool,
  github: GitBranch,
  notion: NotebookText,
  youtube: CirclePlay,
  other: Link2,
} as const;

export function LinkKindIcon({ kind, size = 18 }: { kind: LinkKind; size?: number }) {
  const Icon = ICONS[kind];
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" />;
}
