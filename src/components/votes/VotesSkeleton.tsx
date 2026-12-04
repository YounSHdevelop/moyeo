import { PageBody } from "@/components/layout/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import styles from "./VotesBoard.module.css";

/** 투표 화면 뼈대 (목록 카드 3개 + 패널) — 실제 높이와 같게 */
export function VotesSkeleton() {
  return (
    <PageBody>
      <Skeleton count={2} width="30%" />
      <div className={[styles.layout, styles.skeletonGap].join(" ")}>
        <div className={styles.list}>
          <Skeleton variant="card" height={92} />
          <Skeleton variant="card" height={92} />
          <Skeleton variant="card" height={92} />
        </div>
        <Skeleton variant="card" height={360} />
      </div>
    </PageBody>
  );
}
