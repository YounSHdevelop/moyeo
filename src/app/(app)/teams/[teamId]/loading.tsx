import { PageBody } from "@/components/layout/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import styles from "@/components/team/Dashboard.module.css";

/** 본문만 뼈대 (사이드바는 layout이라 그대로) */
export default function TeamLoading() {
  return (
    <PageBody>
      <Skeleton count={2} width="40%" />
      <div className={styles.grid}>
        <Skeleton variant="card" height={220} className={styles.wide} />
        <Skeleton variant="card" height={220} />
        <Skeleton variant="card" height={220} />
        <Skeleton variant="card" height={220} />
        <Skeleton variant="card" height={220} />
      </div>
    </PageBody>
  );
}
