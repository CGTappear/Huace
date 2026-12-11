import { Link } from "react-router-dom";
import { ArrowUpRight, FileSpreadsheet, Plus, Workflow } from "lucide-react";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { CanvasProjectCard } from "@workbench/components/canvas/canvas-project-card";
import { CanvasDeleteProjectsDialog } from "@workbench/components/canvas/canvas-delete-projects-dialog";
import { useCanvasStore } from "@workbench/stores/canvas/use-canvas-store";

export default function HomePage() {
    const projects = useCanvasStore((state) => state.projects);
    const hydrated = useCanvasStore((state) => state.hydrated);

    return <main className="h-full overflow-y-auto bg-background text-foreground">
        <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-6 sm:px-8 sm:pt-9">
            <section aria-labelledby="huace-home-title" className="grid gap-8 rounded-3xl bg-[#123d35] p-6 text-[#f4f8e8] sm:p-9 lg:grid-cols-[1.1fr_1fr] lg:items-center">
                <div>
                    <div className="flex items-center gap-3">
                        <img src="/logo.svg" alt="" className="size-11 rounded-xl ring-1 ring-white/25" />
                        <h1 id="huace-home-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">画策 <span lang="en" className="font-medium text-[#bfe77b]">Huace</span></h1>
                    </div>
                    <p className="mt-5 max-w-sm text-sm leading-7 text-[#d6e6db] sm:text-base">导入外部项目任务，在同一工作台查看任务流程、依赖关系和甘特排期。</p>
                </div>
                <nav aria-label="项目规划入口" className="grid gap-2.5">
                    <Link to="/planning" className="flex min-h-12 items-center gap-3 rounded-xl bg-[#bfe77b] px-4 py-3 text-sm font-semibold text-[#123d35] transition-colors hover:bg-[#d3f49e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                        <Workflow className="size-5" aria-hidden="true" /> 打开画策 <ArrowUpRight className="ml-auto size-4" aria-hidden="true" />
                    </Link>
                    <Link to="/project-tasks" className="flex min-h-12 items-center gap-3 rounded-xl border border-white/30 px-4 py-3 text-sm font-medium transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                        <FileSpreadsheet className="size-5" aria-hidden="true" /> 导入或导出项目任务 <ArrowUpRight className="ml-auto size-4" aria-hidden="true" />
                    </Link>
                </nav>
            </section>

            <section className="mt-10" aria-labelledby="recent-canvases">
                <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                    <div>
                        <h2 id="recent-canvases" className="text-base font-semibold">最近画布</h2>
                        <p className="mt-1 text-xs text-muted-foreground">继续最近的画布，或新建一个。</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                        <Button asChild variant="ghost" size="sm"><Link to="/canvas">全部画布</Link></Button>
                        <Button asChild size="sm"><Link to="/canvas?mode=new"><Plus className="size-4" />新建画布</Link></Button>
                    </div>
                </div>
                {!hydrated ? <p className="py-10 text-center text-sm text-muted-foreground">正在读取画布…</p> : projects.length ? <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {projects.slice(0, 3).map((project) => <CanvasProjectCard key={project.id} project={project} />)}
                </div> : <div className="mt-5 flex flex-col items-center gap-3 rounded-xl border border-dashed border-border py-10 text-center">
                    <p className="text-sm text-muted-foreground">还没有画布</p>
                    <Button asChild size="sm"><Link to="/canvas?mode=new"><Plus className="size-4" />新建画布</Link></Button>
                </div>}
                <CanvasDeleteProjectsDialog />
            </section>
        </div>
    </main>;
}
