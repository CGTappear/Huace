import { CalendarDays, FileSpreadsheet, Maximize2 } from "lucide-react";

export const navigationTools = [
    { slug: "planning", label: "画策", icon: CalendarDays },
    {
        slug: "canvas",
        label: "画布",
        icon: Maximize2,
    },
    {
        slug: "project-tasks",
        label: "项目任务",
        icon: FileSpreadsheet,
    },
] as const;
