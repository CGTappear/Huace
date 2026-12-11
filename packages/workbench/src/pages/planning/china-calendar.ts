import localforage from "localforage";
import { z } from "zod";
import { network } from "@workbench/services/network/runtime";
import type { Project } from "./model";

const firstPublishedYear = 2007;
const source = "https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master";
const cache = localforage.createInstance({ name: "huace", storeName: "china_calendar", driver: localforage.INDEXEDDB });
const yearSchema = z.object({
    year: z.number().int(),
    papers: z.array(z.string().url().regex(/^https?:\/\//)).min(1),
    days: z.array(z.object({ date: z.string().date(), name: z.string().min(1), isOffDay: z.boolean() })).min(1),
});

type CalendarYear = z.infer<typeof yearSchema>;
export type ChinaDays = ReadonlyMap<string, CalendarYear["days"][number]>;
export type ChinaYearResult =
    | { status: "ready"; data: CalendarYear }
    | { status: "missing" | "error" };

const pending = new Map<number, Promise<ChinaYearResult>>();

export function chinaCalendarYears(start: string, end: string, today: string) {
    const first = Math.max(firstPublishedYear, Number(start.slice(0, 4)));
    // An annual notice can include the preceding December.
    const last = Math.min(Number(today.slice(0, 4)) + 1, Number(end.slice(0, 4)) + 1);
    return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index);
}

export function projectCalendarYears(project: Project, today: string, plan?: ReadonlyMap<string, { start: string; end: string }>) {
    let first = project.start;
    let last = project.start;
    for (const task of project.tasks) {
        const dates = plan?.get(task.id);
        for (const date of [task.pinnedStart, task.pinnedEnd, dates?.start, dates?.end]) {
            if (!date) continue;
            if (date < first) first = date;
            if (date > last) last = date;
        }
    }
    return chinaCalendarYears(first, last, today);
}

export function combineChinaDays(years: Iterable<ChinaYearResult>): ChinaDays {
    const entries = new Map<string, CalendarYear["days"][number]>();
    for (const result of years) {
        if (result.status !== "ready") continue;
        for (const day of result.data.days) entries.set(day.date, day);
    }
    return entries;
}

export function loadChinaCalendarYear(year: number): Promise<ChinaYearResult> {
    if (year < firstPublishedYear) return Promise.resolve({ status: "missing" });
    const request = pending.get(year);
    if (request) return request;
    const key = String(year);
    const load = async (): Promise<ChinaYearResult> => {
        const saved = yearSchema.safeParse(await cache.getItem(key).catch(() => null));
        if (saved.success && saved.data.year === year) return { status: "ready", data: saved.data };
        try {
            const url = `${source}/${year}.json`;
            const response = await fetch(network?.url(url) ?? url);
            if (response.status === 404) return { status: "missing" };
            if (!response.ok) return { status: "error" };
            const data = yearSchema.parse(await response.json());
            if (data.year !== year) return { status: "error" };
            void cache.setItem(key, data).catch(() => {});
            return { status: "ready", data };
        } catch {
            return { status: "error" };
        }
    };
    const result = load().finally(() => pending.delete(year));
    pending.set(year, result);
    return result;
}
