import { useEffect, useRef, useState } from "react";
import { ProductName } from "../components/ui/ProductName";
import { isCompanyName } from "../brand/brandIdentity";
import { Link, useLocation } from "react-router-dom";
import { Tooltip } from "antd";
import { ChevronDown, ChevronLeft } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { useBrandIdentity } from "../brand/BrandContext";
import { firstAllowedPath, matchItem, visibleGroups } from "./navConfig";
import { useSidebarCollapse } from "./useSidebarCollapse";

const CLOSED_GROUPS_KEY = "lms-sidebar-closed-groups";

/** The labels of the groups the user has folded: remembered across pages and reloads. */
function savedClosedGroups(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(CLOSED_GROUPS_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((l) => typeof l === "string") : [];
  } catch {
    return [];
  }
}

/** Sidebar in the brand's primary colour: logo, groups of links that fold, footer. The logo, the name under
 * it and the collapsed mark are the domain's brand (useBrandIdentity); without a brand logo it shows the Sagarsoft mark and the name. */
export function Sidebar() {
  const { pathname } = useLocation();
  const { has } = useAuth();
  const identity = useBrandIdentity();
  const groups = visibleGroups(has);
  const selected = matchItem(pathname)?.path;
  const {
    collapsed: desktopCollapsed,
    toggle,
    setCollapsed,
    mobile,
    drawerOpen,
    setDrawerOpen,
  } = useSidebarCollapse();
  // On a phone the sidebar is a full-width-labels drawer, never the icon-only strip.
  const collapsed = mobile ? false : desktopCollapsed;

  // Launching a course (/my-learning/:enrollmentId) gives the player the room: collapse on entering it. The toggle still reopens it.
  const inPlayer = /^\/my-learning\/[^/]+\/?$/.test(pathname);
  useEffect(() => {
    if (inPlayer) setCollapsed(true);
  }, [inPlayer, setCollapsed]);

  // Close the drawer after navigating, or with Escape.
  useEffect(() => setDrawerOpen(false), [pathname, setDrawerOpen]);
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen, setDrawerOpen]);

  const [closedGroups, setClosedGroups] = useState(savedClosedGroups);
  const toggleGroup = (label: string) => {
    const next = closedGroups.includes(label)
      ? closedGroups.filter((l) => l !== label)
      : [...closedGroups, label];
    setClosedGroups(next);
    try {
      localStorage.setItem(CLOSED_GROUPS_KEY, JSON.stringify(next));
    } catch {
      // storage unavailable - the group still folds for this session
    }
  };
  // Arriving on a page opens its group and brings its link into view.
  const navRef = useRef<HTMLElement>(null);
  const currentGroup = groups.find((g) => g.items.some((i) => i.path === selected))?.label;
  const [arrivedIn, setArrivedIn] = useState<string>();
  if (currentGroup !== arrivedIn) {
    setArrivedIn(currentGroup);
    setClosedGroups((c) => c.filter((l) => l !== currentGroup));
  }
  useEffect(() => {
    if (selected) navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  // Ctrl/Cmd + B opens and closes the sidebar, except while typing: in the rich text editor it means bold.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "b") return;
      if (
        (e.target as HTMLElement | null)?.closest?.(
          'input, textarea, select, [contenteditable="true"]',
        )
      )
        return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  const classes = ["lms-sidebar"];
  if (collapsed) classes.push("is-collapsed");
  if (mobile) classes.push("is-drawer");
  if (mobile && drawerOpen) classes.push("is-open");

  return (
    <>
      {mobile && (
        <div
          className={`lms-sidebar-backdrop${drawerOpen ? " is-open" : ""}`}
          onClick={() => setDrawerOpen(false)}
        />
      )}
      <aside className={classes.join(" ")}>
        {/* Desktop: a round handle on the sidebar's right edge, halfway down, folds it to icons and back. */}
        {!mobile && (
          <Tooltip
            title={`${collapsed ? "Expand Sidebar" : "Collapse Sidebar"} (Ctrl + B)`}
            placement="right"
          >
            <button
              type="button"
              className="lms-sidebar-handle"
              aria-label={collapsed ? "Expand Sidebar" : "Collapse Sidebar"}
              aria-expanded={!collapsed}
              onClick={toggle}
            >
              <ChevronLeft size={16} strokeWidth={2.5} aria-hidden="true" />
            </button>
          </Tooltip>
        )}
        <Link
          to={firstAllowedPath(has) ?? "/"}
          aria-label="Go to Dashboard"
          className={`lms-sidebar-brand${!collapsed && identity?.logoUrl ? " has-brand-logo" : ""}`}
        >
          {collapsed ? (
            <img className="lms-sidebar-mark-img" src={identity?.faviconUrl ?? "/sagarsoft-mark.png"} alt="" />
          ) : identity?.logoUrl ? (
            // a brand's own logo fills the whole header
            <img src={identity.logoUrl} alt={identity.name ?? "Logo"} />
          ) : isCompanyName(identity?.name) ? (
            <>
              <img className="lms-sidebar-lockup" src="/sagarsoft-logo-white.png" alt="Sagarsoft" />
              <ProductName />
            </>
          ) : (
            <>
              <img className="lms-sidebar-mark-img" src="/sagarsoft-mark.png" alt="" />
              <span className="lms-sidebar-names">
                <span className="lms-sidebar-name font-display">
                  {identity?.name}
                </span>              </span>
            </>
          )}
        </Link>

        <nav ref={navRef} aria-label="Main" className="lms-sidebar-nav">
          {groups.map((g, gi) => {
            // the icon-only strip has no labels to fold with, so it shows every group
            const open = collapsed || !g.label || !closedGroups.includes(g.label);
            return (
              <div key={g.label ?? `g${gi}`}>
                {g.label && (
                  <button
                    type="button"
                    className={`lms-nav-label${g.label === currentGroup ? " has-current" : ""}`}
                    aria-expanded={open}
                    aria-controls={`lms-nav-group-${gi}`}
                    disabled={collapsed}
                    onClick={() => toggleGroup(g.label!)}
                  >
                    <span>{g.label}</span>
                    <ChevronDown size={14} aria-hidden="true" />
                  </button>
                )}
                <div id={`lms-nav-group-${gi}`} className={`lms-nav-group${open ? "" : " is-closed"}`} inert={!open}>
                  <div>
                    {g.items.map(({ path, label, icon: Icon }) => (
                      <Tooltip
                        key={path}
                        title={collapsed ? label : undefined}
                        placement="right"
                      >
                        <Link
                          to={path}
                          aria-label={label}
                          className={`lms-nav-link${selected === path ? " active" : ""}`}
                          aria-current={selected === path ? "page" : undefined}
                        >
                          <span className="nav-icon">
                            <Icon size={18} aria-hidden="true" />
                          </span>
                          <span>{label}</span>
                        </Link>
                      </Tooltip>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </nav>

        <div className="lms-sidebar-footer">
          {collapsed ? (
            <>
              <span className="lms-sidebar-year">&copy; 2026</span>
              <strong>Sagarsoft</strong>
            </>
          ) : (
            <>
              <span>Copyright &copy; 2026 Sagarsoft.</span>
              <span>All rights reserved</span>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
