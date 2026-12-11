import { Calendar } from "@infinite-canvas/plugin-sdk/ui/calendar";
import { localDate, type Project } from "./model";
import { workCalendar } from "./scheduler";
import type { ChinaDays, ChinaYearResult } from "./china-calendar";

const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
const pickerDate = (date: string) => new Date(`${date}T12:00:00`);
const dateKey = (date: Date) => [
    String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
].join("-");

export function ProjectCalendar({ project, month, chinaDays, result, onMonthChange, onSelect, onRetry }: {
    project: Project;
    month: string;
    chinaDays: ChinaDays;
    result?: ChinaYearResult;
    onMonthChange: (month: string) => void;
    onSelect: (date: string) => void;
    onRetry: () => void;
}) {
    const calendar = workCalendar(project, chinaDays);
    const customDays = new Set(project.holidays);
    const kind = (date: string) => {
        if (customDays.has(date) || chinaDays.get(date)?.isOffDay) return "holiday";
        if (chinaDays.has(date)) return "makeup";
        return calendar.isWorking(date) ? "workday" : "rest";
    };
    const monthDays = [...chinaDays.values()].filter(day => day.date.startsWith(month))
        .sort((a, b) => a.date.localeCompare(b.date));
    const today = localDate();
    return <section className="huace-project-calendar" aria-labelledby="huace-calendar-title">
        <h3 id="huace-calendar-title">中国大陆工作日历</h3>
        <Calendar mode="single" showOutsideDays={false} weekStartsOn={project.weekStart}
            month={pickerDate(`${month}-01`)} selected={pickerDate(project.start)} today={pickerDate(today)}
            startMonth={pickerDate("0000-01-01")} endMonth={pickerDate("9999-12-01")}
            onMonthChange={date => onMonthChange(dateKey(date).slice(0, 7))}
            onSelect={date => { if (date) onSelect(dateKey(date)); }}
            formatters={{
                formatCaption: date => `${date.getFullYear()} 年 ${date.getMonth() + 1} 月`,
                formatWeekdayName: date => `周${weekdays[date.getDay()]}`,
            }}
            labels={{
                labelPrevious: () => "上个月",
                labelNext: () => "下个月",
                labelDayButton: (date, modifiers) => {
                    const key = dateKey(date);
                    const label = { holiday: "放假", makeup: "调休上班", rest: "休息日", workday: "工作日" }[kind(key)];
                    const name = customDays.has(key) ? "项目自定义休息日" : chinaDays.get(key)?.name;
                    return [key, label, name, modifiers.today && "今天", modifiers.selected && "项目开始日"].filter(Boolean).join("，");
                },
            }}
            modifiers={{
                holiday: date => kind(dateKey(date)) === "holiday",
                makeup: date => kind(dateKey(date)) === "makeup",
                rest: date => kind(dateKey(date)) === "rest",
            }}
            modifiersClassNames={{ holiday: "huace-calendar-holiday", makeup: "huace-calendar-makeup", rest: "huace-calendar-rest" }}
        />
        <p className="huace-field-help">选中日期可设为项目开始日。节假日标「休」，调休补班标「班」，灰色日期为常规休息日，其余为工作日。</p>
        <div className="huace-calendar-status" role="status">
            {result?.status === "ready" && <a href={result.data.papers[0]} target="_blank" rel="noreferrer">查看 {result.data.year} 年放假安排通知</a>}
            {result?.status === "missing" && "该年度暂无节假日安排，暂按常规工作日和自定义休息日排期。"}
            {result?.status === "error" && "暂时无法获取该年度节假日安排，暂按常规工作日和自定义休息日排期。"}
            {!result && "正在获取该年度节假日安排…"}
        </div>
        {result?.status === "error" && <button type="button" onClick={onRetry}>重试</button>}
        {monthDays.length > 0 && <ul className="huace-calendar-events">
            {monthDays.map(day => <li key={day.date}>
                <time dateTime={day.date}>{day.date.slice(5)}</time>
                {day.name} · {customDays.has(day.date) ? "项目休息日" : day.isOffDay ? "放假" : "调休上班"}
            </li>)}
        </ul>}
    </section>;
}
