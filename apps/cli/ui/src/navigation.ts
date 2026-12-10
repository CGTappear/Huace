import { CalendarDays, FileSpreadsheet, FileText, Images, Maximize2 } from "lucide-react";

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
    {
        slug: "assets",
        label: "资产",
        icon: Images,
    },
    {
        slug: "prompts",
        label: "素材",
        icon: FileText,
    },
] as const;
