import { useState } from "react";
import { duplicate, frames, removeGroup, split, type Frame } from "./frames";
import { taskLabel, type Project } from "./model";

export function FrameActions({ project, frame, save }: { project: Project; frame: Frame; save: (p: Project) => void }) {
    const [selected, setSelected] = useState(new Set<string>());
    const tasks = project.tasks.filter(t => t.frameId === frame.id);
    const count = tasks.filter(t => selected.has(t.id)).length;
    const targets = frames(project).filter(f => f.id !== frame.id && !f.locked);
    return <details>
        <summary className="cursor-pointer">复制、拆分、合并与删除</summary>
        <div className="mt-3 grid gap-2">
            <button onClick={() => save(duplicate(project, frame))}>复制分区、任务和内部依赖</button>
            {tasks.length > 1 && <>
                <div className="grid max-h-40 gap-1 overflow-auto">{tasks.map(t => <label key={t.id}>
                    <input type="checkbox" checked={selected.has(t.id)} onChange={e => {
                        const next = new Set(selected);
                        if (e.target.checked) next.add(t.id); else next.delete(t.id);
                        setSelected(next);
                    }} /> {taskLabel(t)}
                </label>)}</div>
                <button disabled={!count || count === tasks.length} onClick={() => save(split(project, frame, selected))}>拆出所选任务（{count}）</button>
            </>}
            {targets.length > 0 && <select value="" aria-label="合并分区" onChange={e => {
                const target = targets.find(f => f.id === e.target.value);
                if (target && window.confirm("合并后任务和关联将转入目标分区，两个分区之间的连线将移除。确认合并？")) save(removeGroup(project, frame, target));
            }}>
                <option value="">合并到其他分区…</option>
                {targets.map(f => <option key={f.id} value={f.id}>{f.text}</option>)}
            </select>}
            <button className="huace-delete" onClick={() => {
                if (window.confirm("删除分区、所属的 " + tasks.length + " 项任务及相关连线？独立标注将保留。")) save(removeGroup(project, frame));
            }}>删除分区及所属任务</button>
        </div>
    </details>;
}
