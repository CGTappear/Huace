import ExcelJS, { type Cell } from "exceljs";
import { localDate, newProject, newTask, parentError, readProject, taskOutline, type Project, type Task } from "./model";
import { combineChinaDays, loadChinaCalendarYear, projectCalendarYears, type ChinaDays } from "./china-calendar";
import { schedule, workCalendar } from "./scheduler";

const sheetName = "✅ 任务";
const headers = [
    "任务名称", "任务描述", "所属项目", "任务责任人", "项目责任人", "事件类型",
    "开始所属周", "结束所属周", "当前状态", "当前状态描述", "优先级", "开始日期",
    "结束日期", "消耗工时（日）", "延期情况", "父记录", "是否完成", "执行结果",
] as const;
type Scalar = string | number | boolean;
type Cells = Partial<Record<(typeof headers)[number], Scalar>>;

function cellValue(cell: Cell, date1904: boolean, dateColumn: boolean): Scalar | undefined {
    const value = cell.result ?? cell.value;
    if (value == null) return;
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if (dateColumn && typeof value === "number") {
        return new Date((value - 25569 + (date1904 ? 1462 : value < 60 ? 1 : 0)) * 86400000).toISOString().slice(0, 10);
    }
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
    // Use displayed text for rich text and hyperlinks, and never carry executable formulas into exports.
    if ("richText" in value || "hyperlink" in value) return cell.text;
    if ("error" in value) return value.error;
}

const text = (value?: Scalar) => String(value ?? "").trim();

function parseDate(value: Scalar | undefined, heading: string, row: number) {
    const input = text(value);
    if (!input) return undefined;
    const parts = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})(?:日)?$/.exec(input);
    const iso = parts && [parts[1], parts[2].padStart(2, "0"), parts[3].padStart(2, "0")].join("-");
    const date = iso && new Date(iso + "T00:00:00Z");
    if (!iso || !date || !Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== iso) {
        throw new Error(`第 ${row} 行「${heading}」日期无效。`);
    }
    return iso;
}

function status(cells: Cells): Task["status"] {
    const state = text(cells.当前状态);
    if (["1", "true", "是", "已完成"].includes(text(cells.是否完成).toLowerCase()) || ["完成", "已完成"].includes(state)) return "done";
    if (["进行中", "处理中"].includes(state)) return "active";
    if (["阻塞", "已阻塞", "暂停", "已暂停"].includes(state)) return "blocked";
    return "todo";
}

function priority(value?: Scalar): Task["priority"] {
    const label = text(value);
    if (["高", "高优先级", "紧急", "P0", "P1"].includes(label)) return "high";
    if (["低", "低优先级", "P3"].includes(label)) return "low";
    return "normal";
}

export async function readTasksExcel(file: ArrayBuffer) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(file);
    const sheet = workbook.getWorksheet(sheetName) ?? workbook.getWorksheet("任务");
    if (!sheet) throw new Error(`找不到「${sheetName}」工作表。`);
    const columns = new Map<string, number>();
    sheet.getRow(1).eachCell((cell, column) => {
        const label = cell.text.trim();
        if (!headers.some(header => header === label)) return;
        if (columns.has(label)) throw new Error(`表头「${label}」重复。`);
        columns.set(label, column);
    });
    for (const header of headers) {
        if (!columns.has(header)) throw new Error(`缺少「${header}」列。`);
    }

    const groups = new Map<string, Project>();
    sheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const cells: Cells = {};
        for (const header of headers) {
            const value = cellValue(row.getCell(columns.get(header)!), Boolean(workbook.properties.date1904), header === "开始日期" || header === "结束日期");
            if (value !== undefined && text(value)) cells[header] = value;
        }
        if (!Object.keys(cells).length) return;
        const title = text(cells.任务名称);
        const group = text(cells.所属项目);
        if (!title || !group) throw new Error(`第 ${rowNumber} 行需要填写「任务名称」和「所属项目」。`);
        let project = groups.get(group);
        if (!project) {
            project = { ...newProject(), title: group };
            groups.set(group, project);
        }

        const pinnedStart = parseDate(cells.开始日期, "开始日期", rowNumber);
        const pinnedEnd = parseDate(cells.结束日期, "结束日期", rowNumber);
        if (pinnedStart && pinnedEnd && pinnedEnd < pinnedStart) {
            throw new Error(`第 ${rowNumber} 行结束日期早于开始日期。`);
        }
        const hours = text(cells["消耗工时（日）"]);
        const days = Number(hours);
        const estimate = hours && Number.isSafeInteger(Math.ceil(days)) && days >= 0 ? Math.max(1, Math.ceil(days)) : 1;
        const task: Task = {
            ...newTask(),
            title,
            status: status(cells),
            assignee: text(cells.任务责任人),
            notes: String(cells.任务描述 ?? ""),
            priority: priority(cells.优先级),
            pinnedStart,
            pinnedEnd,
            estimate,
            excel: { cells, linkedParent: false, estimate },
        };
        project.tasks.push(task);
    });
    if (!groups.size) throw new Error("工作表中没有可导入的任务。");

    const today = localDate();
    const years = new Set<number>();
    for (const project of groups.values()) {
        const dates = project.tasks.flatMap(task => [task.pinnedStart, task.pinnedEnd]).filter((date): date is string => Boolean(date));
        project.start = dates.sort()[0] ?? project.start;
        for (const year of projectCalendarYears(project, today)) years.add(year);
    }
    const chinaDays = combineChinaDays(await Promise.all([...years].map(loadChinaCalendarYear)));
    let unlinkedParents = 0;
    let linkedParents = 0;
    const projects = [...groups.values()].map(project => {
        const calendar = workCalendar(project, chinaDays);
        for (const task of project.tasks) {
            const hours = text(task.excel!.cells["消耗工时（日）"]);
            const days = Number(hours);
            if (hours && Number.isSafeInteger(Math.ceil(days)) && days >= 0) continue;
            if (!task.pinnedStart || !task.pinnedEnd) continue;
            task.estimate = Math.max(1, calendar.count(task.pinnedStart, task.pinnedEnd));
            task.excel!.estimate = task.estimate;
        }
        const tasksByName = new Map<string, Task[]>();
        for (const task of project.tasks) {
            const matches = tasksByName.get(task.title) ?? [];
            matches.push(task);
            tasksByName.set(task.title, matches);
        }
        const parents = new Map(project.tasks.map(task => [task.id, task.parentId]));
        for (const task of project.tasks) {
            const parentName = text(task.excel?.cells.父记录);
            if (!parentName) continue;
            const matches = tasksByName.get(parentName);
            const parent = matches?.length === 1 ? matches[0] : undefined;
            if (!parent || parentError(task.id, parent.id, parents)) {
                unlinkedParents++;
                continue;
            }
            task.parentId = parent.id;
            task.excel!.linkedParent = true;
            parents.set(task.id, parent.id);
            linkedParents++;
        }
        const outline = taskOutline(project.tasks);
        const hierarchical = outline.some(({ depth }) => depth > 0);
        const rowsByDepth = new Map<number, number>();
        outline.forEach(({ task, depth }, index) => {
            const column = hierarchical ? depth : index % 4;
            const row = hierarchical ? rowsByDepth.get(depth) ?? 0 : Math.floor(index / 4);
            rowsByDepth.set(depth, row + 1);
            project.positions[task.id] = { x: 48 + column * 272, y: 48 + row * 152 };
        });
        const imported = readProject(project);
        schedule(imported, chinaDays);
        return imported;
    });
    return { projects, linkedParents, unlinkedParents };
}

export async function writeTasksExcel(projects: Project[], chinaDays?: ChinaDays) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(sheetName);
    sheet.columns = headers.map(header => ({ header, width: 20 }));
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    for (const heading of ["开始日期", "结束日期"] as const) {
        sheet.getColumn(headers.indexOf(heading) + 1).numFmt = "yyyy-mm-dd";
    }
    const stateLabels = { todo: "未开始", active: "进行中", done: "已完成", blocked: "阻塞" };
    const priorityLabels = { high: "高", normal: "中", low: "低" };
    for (const project of projects) {
        const names = new Map(project.tasks.map(task => [task.id, task.title]));
        const dates = project.tasks.some(task => !task.excel) ? schedule(project, chinaDays).dates : undefined;
        for (const task of project.tasks) {
            const raw = task.excel?.cells ?? {};
            const sameStatus = task.excel && status(raw) === task.status;
            const cells: Cells = {
                ...raw,
                任务名称: task.title,
                任务描述: task.notes || undefined,
                所属项目: project.title,
                任务责任人: task.assignee || undefined,
                当前状态: sameStatus ? raw.当前状态 : stateLabels[task.status],
                优先级: task.excel && priority(raw.优先级) === task.priority ? raw.优先级 : priorityLabels[task.priority],
                开始日期: task.excel ? task.pinnedStart : task.pinnedStart ?? dates?.get(task.id)?.start,
                结束日期: task.excel ? task.pinnedEnd : task.pinnedEnd ?? dates?.get(task.id)?.end,
                "消耗工时（日）": task.excel?.estimate === task.estimate ? raw["消耗工时（日）"] : task.estimate,
                父记录: task.parentId ? names.get(task.parentId) : task.excel?.linkedParent ? undefined : raw.父记录,
                是否完成: sameStatus ? raw.是否完成 : task.status === "done" ? "1" : "0",
            };
            sheet.addRow(headers.map(header => {
                const value = cells[header];
                if (value && (header === "开始日期" || header === "结束日期")) {
                    return new Date(`${value}T00:00:00Z`);
                }
                return value ?? null;
            }));
        }
    }
    return workbook.xlsx.writeBuffer();
}
