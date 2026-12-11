import type { ReactNode } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowDownLeft, ArrowUpRight, CalendarDays, GitBranch, X } from "lucide-react";
import { lineShapes, lineSizes, dependencyColors, dependencyKinds, dependencyLabel, edgeId, parentError, priorities, statuses, taskKind, taskKinds, taskLabel, taskProgress, type Dependency, type DependencyColor, type DependencyKind, type Project, type Task } from "./model";
import { DependencyArrowPicker } from "./dependency-arrow";
import { dependencyColorNames } from "./dependency-edge";
import type { schedule } from "./scheduler";

type Plan = ReturnType<typeof schedule>;

export function Field({ label, children }: { label: string; children: ReactNode }) {
    return <label className="huace-field"><span>{label}</span>{children}</label>;
}

export function DetailHeading({ title, onClose }: { title: string; onClose: () => void }) {
    return <header className="huace-detail-heading">
        <h2>{title}</h2>
        <button className="huace-icon-button" type="button" aria-label={`关闭${title}`} title="关闭" onClick={onClose}><X size={16} /></button>
    </header>;
}

function TaskLinks({ title, edges, other, names, plan, onOpen }: {
    title: string; edges: Dependency[]; other: "source" | "target"; names: Map<string, Task>;
    plan: Plan | null; onOpen: (id: string) => void;
}) {
    const Icon = other === "source" ? ArrowDownLeft : ArrowUpRight;
    return <div className="huace-task-links">
        <h4><Icon size={14} />{title} <span>{edges.length}</span></h4>
        {edges.length ? edges.map(edge => {
            const id = edgeId(edge);
            return <button className="huace-task-link" type="button" key={id} onClick={() => onOpen(id)}>
                <span>{taskLabel(names.get(edge[other])!)}</span>
                <span className="huace-type-badge" data-conflict={plan?.conflictingEdges.has(id)}>{dependencyLabel(edge)}</span>
            </button>;
        }) : <p>无</p>}
    </div>;
}

export function TaskDetails({ task, project, plan, onUpdate, onDelete, onConnect, onOpen, onClose }: {
    task: Task; project: Project; plan: Plan | null;
    onUpdate: (changes: Partial<Task>) => void; onDelete: () => void;
    onConnect: (id: string, direction: "incoming" | "outgoing") => void;
    onOpen: (id: string) => void; onClose: () => void;
}) {
    const names = new Map(project.tasks.map(item => [item.id, item]));
    const parents = new Map(project.tasks.map(item => [item.id, item.parentId]));
    const incoming = project.edges.filter(edge => edge.target === task.id);
    const outgoing = project.edges.filter(edge => edge.source === task.id);
    const date = plan?.dates.get(task.id);

    const externalFields = [
        "项目责任人", "事件类型", "开始所属周", "结束所属周", "当前状态描述", "延期情况", "执行结果",
    ].flatMap(label => {
        const value = task.excel?.cells[label];
        return value === undefined ? [] : [{ label, value }];
    });
    const unresolvedParent = !task.parentId && !task.excel?.linkedParent ? String(task.excel?.cells.父记录 ?? "") : "";

    return <aside className="huace-inspector" aria-label="任务详情">
        <DetailHeading title="任务详情" onClose={onClose} />
        <Field label="任务名称"><input className="huace-title-input" value={task.title} onChange={event => onUpdate({ title: event.target.value })} /></Field>
        <div className="huace-field-grid">
            <Field label="状态"><select value={task.status} onChange={event => onUpdate({ status: event.target.value as Task["status"] })}>
                {Object.entries(statuses).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select></Field>
            <Field label="实际进度（%）"><input type="number" min="0" max="100" key={taskProgress(task)} defaultValue={taskProgress(task)}
                disabled={task.status === "done"} onBlur={event => {
                    const progress = event.currentTarget.valueAsNumber;
                    if (Number.isInteger(progress) && progress >= 0 && progress <= 100) onUpdate({ progress });
                    else event.currentTarget.value = String(taskProgress(task));
                }} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} /></Field>
        </div>

        <section className="huace-detail-section">
            <h3><GitBranch size={15} />任务依赖</h3>
            <TaskLinks title="前置任务" edges={incoming} other="source" names={names} plan={plan} onOpen={onOpen} />
            <TaskLinks title="后继任务" edges={outgoing} other="target" names={names} plan={plan} onOpen={onOpen} />
            {project.tasks.length > 1 && <div className="huace-field-grid">
                {(["incoming", "outgoing"] as const).map(direction => <Field key={direction} label={direction === "incoming" ? "添加前置任务" : "添加后继任务"}>
                    <select value="" onChange={event => { if (event.target.value) onConnect(event.target.value, direction); }}>
                        <option value="">请选择</option>
                        {project.tasks.filter(item => item.id !== task.id && !(direction === "incoming" ? incoming : outgoing)
                            .some(edge => edge[direction === "incoming" ? "source" : "target"] === item.id))
                            .map(item => <option key={item.id} value={item.id}>{taskLabel(item)}</option>)}
                    </select>
                </Field>)}
            </div>}
        </section>

        <section className="huace-detail-section">
            <h3><CalendarDays size={15} />计划日期</h3>
            {date && <output className="huace-schedule-result">{date.start} → {date.end}</output>}
            {date?.conflicts.map(message => <p key={message} className="huace-error">{message}</p>)}
            <div className="huace-field-grid">
                <Field label="工期（工作日）"><input type="number" min="0" step="1" key={task.estimate} defaultValue={task.estimate}
                    onBlur={event => {
                        const estimate = event.currentTarget.valueAsNumber;
                        if (Number.isSafeInteger(estimate) && estimate >= 0) {
                            onUpdate({ estimate, kind: estimate === 0 ? "milestone" : task.kind === "milestone" ? "task" : task.kind });
                        } else event.currentTarget.value = String(task.estimate);
                    }}
                    onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} /></Field>
                <Field label="截止日期"><input type="date" value={task.due ?? ""} onChange={event => onUpdate({ due: event.target.value || undefined })} /></Field>
                <Field label="锁定开始"><input type="date" value={task.pinnedStart ?? ""} onChange={event => onUpdate({ pinnedStart: event.target.value || undefined })} /></Field>
                <Field label="锁定结束"><input type="date" value={task.pinnedEnd ?? ""} onChange={event => onUpdate({ pinnedEnd: event.target.value || undefined })} /></Field>
            </div>
        </section>

        <section className="huace-detail-section">
            <h3>WBS 与分工</h3>
            <div className="huace-field-grid">
                <Field label="WBS 编码"><input key={task.wbs} defaultValue={task.wbs} placeholder="如 1.2.1" onBlur={event => {
                    const wbs = event.target.value.trim();
                    if (!wbs || !project.tasks.some(item => item.id !== task.id && item.wbs === wbs)) onUpdate({ wbs: wbs || undefined });
                    else {
                        event.target.value = task.wbs ?? "";
                        toast.error("WBS 编码在项目内必须唯一。");
                    }
                }} /></Field>
                <Field label="任务类型"><select value={taskKind(task)} onChange={event => {
                    const kind = event.target.value as NonNullable<Task["kind"]>;
                    onUpdate({ kind, estimate: kind === "milestone" ? 0 : task.estimate || 1 });
                }}>
                    {Object.entries(taskKinds).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
                </select></Field>
                <Field label="父级 WBS"><select value={task.parentId ?? ""} onChange={event => onUpdate({ parentId: event.target.value || undefined })}>
                    <option value="">无父级</option>
                    {project.tasks.filter(item => !parentError(task.id, item.id, parents))
                        .map(item => <option key={item.id} value={item.id}>{taskLabel(item)}</option>)}
                </select></Field>
                <Field label="部门"><input value={task.department ?? ""} onChange={event => onUpdate({ department: event.target.value })} /></Field>
                <Field label="负责人"><input value={task.assignee} onChange={event => onUpdate({ assignee: event.target.value })} /></Field>
                <Field label="紧急程度"><select value={task.priority} onChange={event => onUpdate({ priority: event.target.value as Task["priority"] })}>
                    {Object.entries(priorities).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
                </select></Field>
                <Field label="分区"><select value={task.frameId ?? ""} onChange={event => onUpdate({ frameId: event.target.value || undefined })}>
                    <option value="">未分组</option>
                    {project.annotations.map(item => item.kind === "frame" && <option key={item.id} value={item.id}>{item.text}</option>)}
                </select></Field>
                <Field label="标签（逗号分隔）"><input key={task.tags.join(",")} defaultValue={task.tags.join(", ")} onBlur={event =>
                    onUpdate({ tags: event.target.value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean) })} /></Field>
            </div>
            <Field label="风险"><textarea aria-label="风险" value={task.risk ?? ""} onChange={event => onUpdate({ risk: event.target.value })} /></Field>
            <Field label="备注"><textarea aria-label="备注" value={task.notes} onChange={event => onUpdate({ notes: event.target.value })} /></Field>
        </section>
        {(externalFields.length > 0 || unresolvedParent) && <section className="huace-detail-section">
            <h3>外部任务字段</h3>
            <dl className="huace-external-fields">
                {externalFields.map(({ label, value }) => <div key={label}>
                    <dt>{label}</dt><dd>{String(value)}</dd>
                </div>)}
                {unresolvedParent && <div><dt>未关联的父记录</dt><dd>{String(unresolvedParent)}</dd></div>}
            </dl>
        </section>}
        <button className="huace-delete" type="button" onClick={onDelete}>删除任务</button>
    </aside>;
}

export function DependencyDetails({ edge, project, plan, onUpdate, onReconnect, onLocate, onDelete, onClose }: {
    edge: Dependency; project: Project; plan: Plan | null;
    onUpdate: (changes: Pick<Dependency, "type" | "lag" | "color" | "shape" | "size" | "arrow">) => boolean;
    onReconnect: (target: string) => void; onLocate: (id: string) => void;
    onDelete: () => void; onClose: () => void;
}) {
    const type = edge.type ?? "FS";
    const definition = dependencyKinds[type];
    const id = edgeId(edge);
    const constraint = plan?.constraints.get(id);
    const conflict = plan?.conflictingEdges.has(id);
    return <aside className="huace-inspector" aria-label="依赖详情">
        <DetailHeading title="依赖详情" onClose={onClose} />
        <div className="huace-dependency-card">
            {(["source", "target"] as const).map(endpoint => {
                const task = project.tasks.find(item => item.id === edge[endpoint])!;
                const date = plan?.dates.get(task.id)?.[definition[endpoint]];
                return <div key={endpoint}>
                    {endpoint === "target" && <div className="huace-dependency-arrow"><ArrowDown size={18} /><span>{type} · {definition.name}</span></div>}
                    <button type="button" className="huace-dependency-task" onClick={() => onLocate(task.id)}>
                        <small>{endpoint === "source" ? "前置任务" : "后继任务"}</small>
                        <strong>{taskLabel(task)}</strong>
                        {date && <small>{definition[endpoint] === "start" ? "开始" : "完成"} · {date}</small>}
                    </button>
                </div>;
            })}
        </div>
        <div className="huace-field-grid">
            <Field label="依赖类型"><select value={type} onChange={event => onUpdate({ type: event.target.value as DependencyKind })}>
                {Object.entries(dependencyKinds).map(([key, item]) => <option key={key} value={key}>{key} · {item.name}</option>)}
            </select></Field>
            <Field label="滞后（工作日）"><input type="number" step="1" key={edge.lag ?? 0} defaultValue={edge.lag ?? 0}
                onBlur={event => {
                    const lag = event.currentTarget.valueAsNumber;
                    if (!Number.isSafeInteger(lag) || !onUpdate({ lag })) event.currentTarget.value = String(edge.lag ?? 0);
                }} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} /></Field>
        </div>
        <p className="huace-field-help">正数表示延后，负数表示提前。</p>
        {constraint && <p className="huace-constraint" data-conflict={Boolean(conflict)}>
            {conflict ? "排期冲突 · " : ""}后继任务{constraint.target === "start" ? "开始" : "完成"}不得早于 {constraint.date}
        </p>}
        <div className="huace-field-grid">
            <Field label="连线形状"><select value={edge.shape ?? "curve"} onChange={event => onUpdate({ shape: event.target.value as keyof typeof lineShapes })}>
                {Object.entries(lineShapes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select></Field>
            <Field label="线条粗细"><select value={edge.size ?? "normal"} onChange={event => onUpdate({ size: event.target.value as keyof typeof lineSizes })}>
                {Object.entries(lineSizes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select></Field>
        </div>
        <DependencyArrowPicker value={edge.arrow ?? "solid"} onChange={arrow => onUpdate({ arrow })} />
        <Field label="依赖线颜色"><select value={edge.color ?? ""} onChange={event =>
            onUpdate({ color: (event.target.value || undefined) as DependencyColor | undefined })}>
            <option value="">自动配色</option>
            {dependencyColors.map(color => <option key={color} value={color}>{dependencyColorNames[color]}</option>)}
        </select></Field>
        <Field label="更换后继任务"><select value={edge.target} onChange={event => onReconnect(event.target.value)}>
            {project.tasks.filter(item => item.id !== edge.source).map(item => <option key={item.id} value={item.id}>{taskLabel(item)}</option>)}
        </select></Field>
        <button className="huace-delete" type="button" onClick={onDelete}>删除依赖</button>
    </aside>;
}
