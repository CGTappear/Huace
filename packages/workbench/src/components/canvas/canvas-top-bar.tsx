import type { ReactNode } from "react";
import type { ScopeBinding } from "@infinite-canvas/plugin-sdk/runtime";
import { UserStatusActions } from "@workbench/components/layout/user-status-actions";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { useThemeStore } from "@workbench/stores/use-theme-store";

export function CanvasTopBar({ canvasScope, children }: { canvasScope: ScopeBinding; children: ReactNode }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    return <header className="relative z-[70] col-span-2 grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 border-b px-2 py-1.5 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)]"
        style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border }}>
        <div className="min-w-0">
            <UserStatusActions variant="canvas" region="canvas-leading" canvasScope={canvasScope} />
        </div>
        <div className="col-span-2 row-start-2 flex min-w-0 justify-center xl:col-span-1 xl:col-start-2 xl:row-start-1">
            {children}
        </div>
        <div className="col-start-2 row-start-1 flex items-center justify-end xl:col-start-3">
            <UserStatusActions variant="canvas" canvasScope={canvasScope} />
        </div>
    </header>;
}
