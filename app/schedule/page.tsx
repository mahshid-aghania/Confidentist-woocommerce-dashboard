import CourseSchedule from "@/components/schedule/CourseSchedule";
import { loadSchedule } from "@/lib/schedule/source";

export const dynamic = "force-dynamic";

// Master Course Schedule: every session from every schedule page on the website.
export default async function SchedulePage() {
  const data = await loadSchedule();
  return (
    <div>
      <CourseSchedule data={data} variant="full" />
    </div>
  );
}
