import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  Folder, FileText, FileCode2, Box, Image as ImageIcon, FileSpreadsheet, File as FileIcon,
  Star, MoreVertical, Upload, FolderPlus, Search, LayoutGrid, List, Loader2, Download,
  Link2, History, Pencil, Trash2, ChevronRight, Home, Lock, FolderTree, Building2,
  BriefcaseBusiness, Handshake, UsersRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  createFolder, downloadNode, extOf, fetchBreadcrumbs, fetchChildren, fetchDriveCategoryTemplates, fetchFavorites, formatBytes,
  fetchDepartmentDriveRoots, renameNode, searchDepartmentDriveNodes, toggleStar, trashNode, uploadFile, FOLDER_COLOR, type DriveNode,
} from "@/lib/drive";
import { BulkMoveDialog } from "./BulkMoveDialog";
import { BulkTagDialog } from "./BulkTagDialog";
import { FilePreviewDialog } from "./FilePreviewDialog";
import { RevisionsDialog } from "./RevisionsDialog";
import { ShareNodeDialog } from "./ShareNodeDialog";
import { fetchDriveProjectBoms, type DriveProjectBomSummary } from "@/lib/project-bom.functions";
import { readWorkspaceDepartmentId, WORKSPACE_CONTEXT_EVENT } from "@/lib/workspace-context";
import { useAuth } from "@/hooks/useAuth";
import { buildDepartmentDriveTaxonomy } from "@/lib/department-drive-navigation";
import { canPresentProjectBoms, shouldRequestProjectBoms } from "@/lib/drive-presentation-policy";
import { fetchCanonicalDepartments } from "@/lib/tasks";
import { Switch } from "@/components/ui/switch";

type Filter = "all" | "common" | "internal" | "client" | "other" | "starred" | "boms";

function iconFor(node: DriveNode) {
  if (node.node_type === "FOLDER") return Folder;
  const e = extOf(node.name);
  if (e === "pdf") return FileText;
  if (["bin", "hex", "elf", "uf2"].includes(e)) return FileCode2;
  if (["stl", "step", "stp"].includes(e)) return Box;
  if (["png", "jpg", "jpeg", "webp", "gif", "svg"].includes(e)) return ImageIcon;
  if (["csv", "xls", "xlsx"].includes(e)) return FileSpreadsheet;
  return FileIcon;
}

export function DriveBrowser({ projectId = null, departmentId = null, initialNodeId, restrictedFolderId = null }: { projectId?: string | null; departmentId?: string | null; initialNodeId?: string; restrictedFolderId?: string | null }) {
  const qc = useQueryClient();
  const { role, user, permissions, employeeStatus } = useAuth();
  const mayTag = Boolean(user && permissions?.includes("documents.bulk_tag") && employeeStatus !== "EXITED" && employeeStatus !== "SUSPENDED");
  const fetchBoms = useServerFn(fetchDriveProjectBoms);
  const [workspaceDepartmentId, setWorkspaceDepartmentId] = useState<string | null>(() => readWorkspaceDepartmentId());
  const [folderId, setFolderId] = useState<string | null>(null);
  const [lockedFolderId, setLockedFolderId] = useState<string | null>(null);
  const isRestrictedFolder = Boolean(restrictedFolderId);
  const [search, setSearch] = useState("");
  const [moveFolder, setMoveFolder] = useState<string | null>(null);
  const [tagOpen, setTagOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [fileType, setFileType] = useState<"all" | Exclude<DriveNode["file_type"], null> | "ppap">("all");
  const [acrossProjects, setAcrossProjects] = useState(false);
  const [view, setView] = useState<"grid" | "list">("list");
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<DriveNode | null>(null);
  const [revisionsFor, setRevisionsFor] = useState<DriveNode | null>(null);
  const [shareFor, setShareFor] = useState<DriveNode | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const { data: initialNode, isError: initialNodeError, isSuccess: initialNodeRead, refetch: retryInitialNode } = useQuery({
    queryKey: ["drive_node", initialNodeId, user?.id],
    queryFn: async () => {
      const { data, error } = await (await import("@/integrations/supabase/client")).supabase.from("drive_nodes").select("*").eq("id", initialNodeId ?? "").eq("is_trashed", false).maybeSingle();
      if (error) throw error;
      return data as DriveNode | null;
    },
    enabled: Boolean(initialNodeId),
  });
  const activeDepartmentId = departmentId ?? workspaceDepartmentId ?? initialNode?.department_id ?? null;
  const canBrowseAllWorkspaces = role === "admin" && !activeDepartmentId;
  const { data: departments = [] } = useQuery({ queryKey: ["active-departments"], queryFn: fetchCanonicalDepartments });
  const activeDepartment = useMemo(() => departments.find((department) => department.id === activeDepartmentId) ?? null, [departments, activeDepartmentId]);
  const isSalesDepartment = activeDepartment?.code === "SALES" || activeDepartment?.name.toLowerCase() === "sales";
  const canBrowseProjectBoms = canPresentProjectBoms(activeDepartment);
  const childrenKey = ["drive_children", projectId, activeDepartmentId, folderId];
  const { data: nodes = [], isLoading, isError, error, refetch: refetchChildren } = useQuery({
    queryKey: childrenKey,
    queryFn: () => fetchChildren(folderId, projectId, activeDepartmentId),
    enabled: Boolean(projectId || activeDepartmentId || canBrowseAllWorkspaces),
    retry: false,
  });
  const { data: departmentNodes = [], isLoading: isSearchingAcrossProjects, isError: isAcrossProjectsError, error: acrossProjectsError, refetch: refetchAcrossProjects } = useQuery({
    queryKey: ["department_drive_nodes", activeDepartmentId],
    queryFn: () => searchDepartmentDriveNodes(activeDepartmentId ?? ""),
    enabled: Boolean(acrossProjects && activeDepartmentId && !projectId),
    retry: false,
  });
  const { data: crumbs = [] } = useQuery({
    queryKey: ["drive_crumbs", folderId],
    queryFn: () => (folderId ? fetchBreadcrumbs(folderId) : Promise.resolve([])),
    enabled: !!folderId,
  });
  const { data: favorites = new Set<string>() } = useQuery({
    queryKey: ["drive_favorites"],
    queryFn: fetchFavorites,
  });
  const { data: projectBoms = [], isLoading: bomsLoading, isError: bomsError, error: bomsErrorDetail } = useQuery({
    queryKey: ["drive_project_boms", activeDepartmentId],
    queryFn: () => fetchBoms(),
    enabled: shouldRequestProjectBoms({ filter, department: activeDepartment }),
  });
  const { data: categories = [] } = useQuery({
    queryKey: ["drive_category_templates", activeDepartmentId],
    queryFn: () => fetchDriveCategoryTemplates(activeDepartmentId),
    enabled: Boolean(activeDepartmentId),
  });
  const { data: departmentRoots = [] } = useQuery({
    queryKey: ["department_drive_roots", activeDepartmentId],
    queryFn: () => fetchDepartmentDriveRoots(activeDepartmentId ?? ""),
    enabled: Boolean(activeDepartmentId && !projectId),
  });

  useEffect(() => {
    const syncWorkspace = () => setWorkspaceDepartmentId(readWorkspaceDepartmentId());
    window.addEventListener(WORKSPACE_CONTEXT_EVENT, syncWorkspace);
    window.addEventListener("storage", syncWorkspace);
    return () => {
      window.removeEventListener(WORKSPACE_CONTEXT_EVENT, syncWorkspace);
      window.removeEventListener("storage", syncWorkspace);
    };
  }, []);

  useEffect(() => {
    setFolderId(null);
    setLockedFolderId(null);
    setSearch("");
    setFilter("all");
    setFileType("all");
    setAcrossProjects(false);
    setPreview(null);
    setRevisionsFor(null);
    setShareFor(null);
  }, [departmentId, workspaceDepartmentId, projectId]);

  useEffect(() => {
    if (filter === "boms" && !canBrowseProjectBoms) setFilter("all");
  }, [filter, canBrowseProjectBoms]);

  useEffect(() => {
    if (!initialNode || initialNode.is_trashed) return;
    if (initialNode.node_type === "FOLDER") {
      setFolderId(initialNode.id);
      setLockedFolderId(initialNode.is_locked ? initialNode.id : null);
    }
    else setPreview(initialNode);
  }, [initialNode, departmentId]);

  useEffect(() => {
    setPreview((current) => current?.id === initialNodeId ? current : null);
  }, [initialNodeId]);

  useEffect(() => {
    if (!restrictedFolderId || !folderId) return;
    if (folderId === restrictedFolderId) return;
    setFolderId(restrictedFolderId);
    setLockedFolderId(restrictedFolderId);
    setSearch("");
  }, [folderId, restrictedFolderId]);

  useEffect(() => {
    if (!activeDepartmentId || projectId || folderId || filter === "all" || filter === "other" || filter === "starred" || filter === "boms") return;
    const folderKind = filter === "common" ? "DEPARTMENT_STANDARDS" : filter === "internal" ? "INTERNAL_PROJECTS" : "CLIENT_PROJECTS";
    const target = departmentRoots.find((root) => root.folder_kind === folderKind);
    if (target) setFolderId(target.id);
  }, [activeDepartmentId, departmentRoots, filter, folderId, projectId]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["drive_children"] });
    qc.invalidateQueries({ queryKey: ["drive_favorites"] });
  };

  const activeNodes = acrossProjects ? departmentNodes : nodes;
  const tagReadable = Boolean(user && (role === "admin" || permissions?.some((permission) =>
    permission === "documents.view" || permission === "documents.edit" || permission === "documents.bulk_tag"
  )) && employeeStatus !== "EXITED" && employeeStatus !== "SUSPENDED");
  const nodeIdsForTags = useMemo(() => activeNodes.filter((node) => node.node_type === "FILE")
    .map((node) => node.id).sort(), [activeNodes]);
  const fileTags = useQuery({
    queryKey: ["drive-document-tag-links", user?.id, nodeIdsForTags],
    enabled: tagReadable && !isRestrictedFolder && nodeIdsForTags.length > 0,
    queryFn: async () => {
      type TagRow = { node_id: string; tag: { label: string; is_active: boolean } | null };
      const client = supabase as unknown as {
        from(name: "drive_document_tag_links"): {
          select(columns: string): { in(column: string, ids: string[]): {
            order(column: string): { order(column: string): { range(from: number, to: number): PromiseLike<{
              data: TagRow[] | null; error: { message: string } | null;
            }> } };
          } };
        };
      };
      const map = new Map<string, { label: string; is_active: boolean }[]>();
      for (let start = 0; start < nodeIdsForTags.length; start += 100) {
        const ids = nodeIdsForTags.slice(start, start + 100);
        for (let offset = 0; ; offset += 250) {
          const { data, error } = await client.from("drive_document_tag_links")
            .select("node_id,tag:drive_document_tags!inner(label,is_active)").in("node_id", ids)
            .order("node_id").order("tag_id").range(offset, offset + 249);
          if (error) throw error;
          for (const row of data ?? []) {
            if (row.tag) map.set(row.node_id, [...(map.get(row.node_id) ?? []), row.tag]);
          }
          if ((data?.length ?? 0) < 250) break;
        }
      }
      return map;
    },
  });
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeNodes.filter((n) => {
      if (q && !n.name.toLowerCase().includes(q) && !fileTags.data?.get(n.id)?.some((tag) => tag.label.toLowerCase().includes(q))) return false;
      if (filter === "starred" && !(n.is_starred || favorites.has(n.id))) return false;
      if (fileType === "ppap" && !n.slug.startsWith("ppap") && !n.name.includes("PPAP") && n.file_type !== "PPAP_DOC") return false;
      if (filter === "other") return false;
      if (fileType !== "all" && fileType !== "ppap" && n.file_type !== fileType) return false;
      return true;
    });
  }, [activeNodes, search, filter, fileType, favorites, fileTags.data]);
  const eligibleTagFiles = visible.filter((node) => node.node_type === "FILE" && Boolean(node.department_id) && !node.is_locked && !node.is_trashed);
  const showTagAction = mayTag && !isRestrictedFolder && !acrossProjects && filter !== "boms" && eligibleTagFiles.length > 0;
  const moveFiles = eligibleTagFiles.filter((file) => file.parent_id === folderId &&
    String(file.metadata?.sales_structured_docx) !== "true");
  const showMoveAction = Boolean(user && permissions?.includes("documents.bulk_move") &&
    employeeStatus !== "EXITED" && employeeStatus !== "SUSPENDED" && folderId &&
    lockedFolderId !== folderId && !isRestrictedFolder && !acrossProjects &&
    filter !== "boms" && moveFiles.length);
  const availableFileTypes = useMemo(() => Array.from(new Set(
    activeNodes.flatMap((node) => node.file_type ? [node.file_type] : []),
  )).sort(), [activeNodes]);

  const rootCategories = useMemo(() => {
    if (projectId || folderId) return [];
    return categories.filter((category) => category.placement === "COMMON" && category.is_active);
  }, [categories, folderId, projectId]);
  const departmentTaxonomy = useMemo(() => buildDepartmentDriveTaxonomy(departmentRoots, categories), [departmentRoots, categories]);

  const visibleBoms = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projectBoms as DriveProjectBomSummary[];
    return (projectBoms as DriveProjectBomSummary[]).filter((bom) =>
      [bom.bom_number, bom.name, bom.project_name, bom.project_code, bom.source_filename]
        .filter(Boolean)
        .some((value) => value?.toLowerCase().includes(q)),
    );
  }, [projectBoms, search]);

  async function handleUpload(files: FileList | null) {
    if (isRestrictedFolder || lockedFolderId === folderId || !files?.length) return;
    for (const file of Array.from(files)) {
      try {
        setBusy(`Uploading ${file.name}…`);
        await uploadFile({ file, parentId: folderId, projectId: projectId ?? initialNode?.project_id ?? null, departmentId: activeDepartmentId, onProgress: (l) => setBusy(`${file.name}: ${l}`) });
        toast.success(`${file.name} uploaded`);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : `Could not upload ${file.name}`);
      }
    }
    setBusy(null);
    refresh();
  }

  async function handleNewFolder() {
    if (isRestrictedFolder || lockedFolderId === folderId) return;
    const name = window.prompt("Folder name");
    if (!name?.trim()) return;
    try {
      await createFolder({ name: name.trim(), parentId: folderId, projectId: projectId ?? initialNode?.project_id ?? null, departmentId: activeDepartmentId });
      toast.success("Folder created");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create the folder");
    }
  }

  async function handleRename(node: DriveNode) {
    if (isRestrictedFolder) return;
    const name = window.prompt("New name", node.name);
    if (!name?.trim() || name === node.name) return;
    try {
      await renameNode(node.id, name.trim());
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not rename");
    }
  }

  async function handleTrash(node: DriveNode) {
    if (isRestrictedFolder) return;
    if (!window.confirm(`Move "${node.name}" to trash?`)) return;
    try {
      await trashNode(node);
      toast.success("Moved to trash");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove this item");
    }
  }

  async function handleStar(node: DriveNode) {
    if (isRestrictedFolder) return;
    try {
      const on = await toggleStar(node.id);
      qc.setQueryData(["drive_favorites"], (prev: Set<string> | undefined) => {
        const next = new Set(prev ?? []);
        if (on) next.add(node.id);
        else next.delete(node.id);
        return next;
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update the star");
    }
  }

  function openNode(node: DriveNode) {
    if (isRestrictedFolder) return;
    if (node.node_type === "FOLDER") {
      setFolderId(node.id);
      setLockedFolderId(node.is_locked ? node.id : null);
      setSearch("");
    } else {
      setPreview(node);
    }
  }

  const Row = ({ node }: { node: DriveNode }) => {
    const Icon = iconFor(node);
    const starred = node.is_starred || favorites.has(node.id);
    const menu = (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={(e) => e.stopPropagation()}>
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
          <DropdownMenuItem onClick={() => handleStar(node)} disabled={isRestrictedFolder}>
            <Star className="h-4 w-4 mr-2" /> {starred ? "Remove star" : "Star as audit-critical"}
          </DropdownMenuItem>
          {node.node_type === "FILE" && (
            <>
              <DropdownMenuItem onClick={() => downloadNode(node)}>
                <Download className="h-4 w-4 mr-2" /> Download
              </DropdownMenuItem>
              <DropdownMenuItem disabled={isRestrictedFolder} onClick={async () => {
                const url = new URL("/drive", window.location.origin);
                url.searchParams.set("node", node.id);
                if (node.department_id) url.searchParams.set("department", node.department_id);
                try {
                  await navigator.clipboard.writeText(url.toString());
                  toast.success("Portal link copied. Recipients need existing access.");
                } catch {
                  toast.error("Could not copy the portal link.");
                }
              }}>
                <Link2 className="h-4 w-4 mr-2" /> Copy portal link
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setShareFor(node)} disabled={isRestrictedFolder}>
                <Link2 className="h-4 w-4 mr-2" /> Manage external links
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setRevisionsFor(node)}>
                <History className="h-4 w-4 mr-2" /> Versions (v{node.current_version})
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => handleRename(node)} disabled={isRestrictedFolder || node.is_locked}>
            <Pencil className="h-4 w-4 mr-2" /> Rename
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => handleTrash(node)}
            disabled={isRestrictedFolder || node.is_locked}
            className="text-destructive"
          >
            <Trash2 className="h-4 w-4 mr-2" /> Move to trash
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );

    if (view === "grid") {
      return (
        <Card
          className="p-3 cursor-pointer hover:border-primary/50 transition-colors"
          onClick={() => openNode(node)}
        >
          <div className="flex items-start justify-between">
            <Icon className={cn("h-8 w-8", node.node_type === "FOLDER" ? FOLDER_COLOR[node.slug] ?? "text-muted-foreground" : "text-muted-foreground")} />
            <div className="flex items-center">
              {starred && <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />}
              {menu}
            </div>
          </div>
          <p className="mt-2 truncate text-sm font-medium" title={node.name}>{node.name}</p>
          <DocumentTagBadges tags={fileTags.data?.get(node.id)} />
          <p className="text-xs text-muted-foreground">
            {node.node_type === "FOLDER" ? "Folder" : formatBytes(node.file_size_bytes)}
          </p>
        </Card>
      );
    }

    return (
      <div
        className="flex items-center gap-3 border-b px-3 py-2 text-sm hover:bg-accent/50 cursor-pointer"
        onClick={() => openNode(node)}
      >
        <Icon className={cn("h-4 w-4 flex-shrink-0", node.node_type === "FOLDER" ? FOLDER_COLOR[node.slug] ?? "text-muted-foreground" : "text-muted-foreground")} />
        <span className="min-w-0 flex-1"><span className="block truncate">{node.name}</span><DocumentTagBadges tags={fileTags.data?.get(node.id)} /></span>
        {node.is_locked && <Lock className="h-3 w-3 text-muted-foreground" />}
        {starred && <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />}
        {node.node_type === "FILE" && node.current_version > 1 && (
          <Badge variant="secondary" className="text-[10px]">v{node.current_version}</Badge>
        )}
        <span className="hidden sm:block w-20 text-right text-xs text-muted-foreground">
          {node.node_type === "FOLDER" ? "—" : formatBytes(node.file_size_bytes)}
        </span>
        <span className="hidden md:block w-24 text-right text-xs text-muted-foreground">
          {new Date(node.updated_at).toLocaleDateString()}
        </span>
        {menu}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px] flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={acrossProjects ? "Search authorized project folders…" : "Search file names or tags…"}
              className="pl-8"
            />
          </div>
          <Button
            variant={filter === "starred" ? "default" : "outline"}
            size="icon"
            onClick={() => setFilter(filter === "starred" ? "all" : "starred")}
            className="shrink-0"
            title="Starred items"
          >
            <Star className={cn("h-4 w-4", filter === "starred" && "fill-current")} />
          </Button>
        </div>
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            {!projectId && activeDepartmentId && <TabsTrigger value="common">Common</TabsTrigger>}
            {!projectId && activeDepartmentId && <TabsTrigger value="internal">Internal</TabsTrigger>}
            {!projectId && activeDepartmentId && <TabsTrigger value="client">Client</TabsTrigger>}
          </TabsList>
        </Tabs>
        <Select value={fileType} onValueChange={(value) => setFileType(value as typeof fileType)} disabled={filter === "boms" || availableFileTypes.length === 0}>
          <SelectTrigger className="w-[160px]" aria-label="Document type filter">
            <SelectValue placeholder="Document type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All document types</SelectItem>
            <SelectItem value="ppap">PPAP documents</SelectItem>
            {availableFileTypes.filter((type) => type !== "PPAP_DOC").map((type) => <SelectItem key={type} value={type}>{type.replaceAll("_", " ")}</SelectItem>)}
          </SelectContent>
        </Select>
        {!projectId && activeDepartmentId && (
          <div className="flex items-center gap-2 text-sm">
            <Switch
              id="across-projects"
              checked={acrossProjects}
              onCheckedChange={setAcrossProjects}
              disabled={filter === "boms" || filter === "other"}
            />
            <label htmlFor="across-projects" className="cursor-pointer whitespace-nowrap">Across projects</label>
          </div>
        )}
        <Button variant="outline" size="icon" onClick={() => setView(view === "list" ? "grid" : "list")} disabled={filter === "boms"}>
          {view === "list" ? <LayoutGrid className="h-4 w-4" /> : <List className="h-4 w-4" />}
        </Button>
        <Button variant="outline" onClick={handleNewFolder} disabled={isRestrictedFolder || lockedFolderId === folderId || filter === "boms" || filter === "other"}>
          <FolderPlus className="h-4 w-4 mr-1" /> Folder
        </Button>
        <Button onClick={() => fileInput.current?.click()} disabled={isRestrictedFolder || lockedFolderId === folderId || !!busy || filter === "boms" || filter === "other"}>
          {busy ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Upload className="h-4 w-4 mr-1" />} Upload
        </Button>
        {showMoveAction && <Button variant="outline" onClick={() => setMoveFolder(folderId)}>Move files</Button>}
        {showMoveAction && folderId && moveFolder === folderId && user && (
          <BulkMoveDialog key={folderId} sourceId={folderId} actorId={user.id} files={moveFiles}
            onClose={() => setMoveFolder(null)} onMoved={() => {
              void qc.invalidateQueries({ queryKey: ["department_drive_nodes"] });
              void qc.invalidateQueries({ queryKey: ["drive_node"] });
              void qc.invalidateQueries({ queryKey: ["drive_crumbs"] });
              refresh();
            }} />
        )}
        {showTagAction && <Button variant="outline" onClick={() => setTagOpen(true)}>Tag files</Button>}
        {showTagAction && tagOpen && user && (
          <BulkTagDialog key={folderId ?? "root"} files={eligibleTagFiles} actorId={user.id} onClose={() => setTagOpen(false)} onApplied={() => qc.invalidateQueries({ queryKey: ["drive-document-tag-links"] }, { throwOnError: true })} />
        )}
        <input
          ref={fileInput}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            handleUpload(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      <div className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
        <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => { if (isRestrictedFolder) return; setFilter("all"); setFolderId(null); setLockedFolderId(null); }} disabled={isRestrictedFolder}>
          <Home className="h-3.5 w-3.5" /> {projectId ? "Project files" : "Drive"}
        </button>
        {crumbs.map((c) => (
          <span key={c.id} className="inline-flex items-center gap-1">
            <ChevronRight className="h-3.5 w-3.5" />
            <button
              className={cn("hover:text-foreground", c.id === folderId && "text-foreground font-medium")}
              onClick={() => { if (isRestrictedFolder) return; setFolderId(c.id); setLockedFolderId(null); }}
              disabled={isRestrictedFolder}
            >
              {c.name}
            </button>
          </span>
        ))}
      </div>

      {!projectId && activeDepartmentId && !folderId && (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4" aria-label="Department Drive groups">
          {departmentTaxonomy.map((entry) => (
            <Card key={entry.key} className="p-3">
              <p className="text-sm font-medium">{entry.label}</p>
              <p className="mt-1 text-xs text-muted-foreground">{entry.description}</p>
              {entry.mappingState === "mapped" ? (
                <Button variant="link" size="sm" className="mt-2 h-auto px-0 text-xs" onClick={() => setFilter(entry.key)}>
                  Open group
                </Button>
              ) : (
                <p className="mt-2 text-xs text-destructive">No verified folder mapping</p>
              )}
            </Card>
          ))}
        </div>
      )}

      {!projectId && activeDepartmentId && !folderId && (
        <p className="text-xs text-muted-foreground">
          {acrossProjects
            ? "Across projects uses the existing authorized Drive records for this department. Group and document-type filters use the same folder and file metadata; no files are copied."
            : "Document type filtering becomes available inside an authorized folder and uses the file metadata in that folder."}
        </p>
      )}

      {!projectId && activeDepartmentId && !folderId && isSalesDepartment && (
        <Card className="p-4" aria-label="Sales Work registers">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-base font-semibold">Sales Work registers</p>
              <p className="text-sm text-muted-foreground">Follow the existing customer-to-handover sequence from this Sales Drive.</p>
            </div>
            <Badge variant="outline">Authorized views only</Badge>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
            <Button variant="outline" className="justify-start" asChild>
              <Link to="/customers"><Building2 className="size-4" /> Customer</Link>
            </Button>
            <UnavailableSalesRegister icon={<FileText className="size-4" />} label="Enquiry" />
            <UnavailableSalesRegister icon={<BriefcaseBusiness className="size-4" />} label="Opportunity / proposal" />
            <UnavailableSalesRegister icon={<Handshake className="size-4" />} label="Quotation / contract" />
            <UnavailableSalesRegister icon={<UsersRound className="size-4" />} label="Orders / handover" />
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Customer records open in their existing list. The remaining register views are unavailable until dedicated authorized read views exist; proposal actions remain on the Sales page.</p>
        </Card>
      )}

      {!projectId && !activeDepartmentId && !canBrowseAllWorkspaces ? <Card className="p-8 text-center text-muted-foreground">Select a department workspace to open its Drive.</Card> : <>
      {busy && <p className="text-xs text-muted-foreground">{busy}</p>}

       {filter === "boms" ? (
        bomsLoading ? (
          <Card className="p-8 text-center text-muted-foreground">Loading project BOMs…</Card>
        ) : bomsError ? (
          <Card className="border-destructive/40 bg-destructive/5 p-8 text-center text-sm text-destructive">
            {bomsErrorDetail instanceof Error ? bomsErrorDetail.message : "Project BOMs could not be loaded with your current access."}
          </Card>
        ) : visibleBoms.length === 0 ? (
          <Card className="p-8 text-center text-muted-foreground">No accessible project BOMs match this search.</Card>
        ) : (
          <Card className="overflow-hidden">
            {visibleBoms.map((bom) => (
              <Link
                key={bom.id}
                to="/bom"
                search={{ loadBom: bom.id } as any}
                className="flex items-center gap-3 border-b px-3 py-3 text-sm last:border-b-0 hover:bg-accent/50"
              >
                <FileSpreadsheet className="h-5 w-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{bom.name}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{bom.bom_number}</span>
                    {bom.revision && <Badge variant="secondary">Rev {bom.revision}</Badge>}
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                    <span>{bom.project_code ? `${bom.project_code} · ` : ""}{bom.project_name}</span>
                    <span>{bom.line_count} line items</span>
                    {bom.source_filename && <span className="truncate">{bom.source_filename}</span>}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </Link>
            ))}
          </Card>
        )
       ) : filter === "other" ? (
        <Card className="p-8 text-center text-muted-foreground">Other department work has no verified folder mapping yet.</Card>
       ) : acrossProjects && isSearchingAcrossProjects ? (
        <Card className="p-8 text-center text-muted-foreground">Searching authorized project folders…</Card>
       ) : acrossProjects && isAcrossProjectsError ? (
        <Card role="alert" className="border-destructive/40 bg-destructive/5 p-8 text-center text-sm text-destructive"><p>{acrossProjectsError instanceof Error ? `Project files could not be loaded. ${acrossProjectsError.message}` : "Project files could not be loaded with your current access."}</p><Button variant="outline" size="sm" className="mt-3" onClick={() => void refetchAcrossProjects()}>Retry</Button></Card>
       ) : isLoading ? (
        <Card className="p-8 text-center text-muted-foreground">Loading…</Card>
       ) : isError ? (
        <Card role="alert" className="border-destructive/40 bg-destructive/5 p-8 text-center text-sm text-destructive"><p>{error instanceof Error ? `Project files could not be loaded. ${error.message}` : "Project files could not be loaded with your current access."}</p><Button variant="outline" size="sm" className="mt-3" onClick={() => void refetchChildren()}>Retry</Button></Card>
       ) : visible.length === 0 ? (
        <Card className="p-8 text-center text-muted-foreground">
          {acrossProjects ? "No accessible items match these department and document-type filters." : "No accessible items are stored in this folder."}
        </Card>
      ) : view === "grid" ? (
        <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
          {visible.map((n) => <Row key={n.id} node={n} />)}
        </div>
      ) : (
        <Card className="overflow-hidden">
          {visible.map((n) => <Row key={n.id} node={n} />)}
        </Card>
      )}

       {rootCategories.length > 0 && filter === "all" && (
         <div className="border-t pt-4">
           <div className="mb-2 flex items-center gap-2 text-sm font-medium"><FolderTree className="h-4 w-4 text-muted-foreground" /> Department document categories</div>
           <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
             {rootCategories.map((category) => (
               <Card key={category.id} className="flex items-center gap-3 p-3">
                 <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                 <div className="min-w-0"><p className="truncate text-sm font-medium">{category.label}</p><p className="text-xs text-muted-foreground">Common department documents</p></div>
               </Card>
             ))}
           </div>
         </div>
       )}

      {initialNodeId && (initialNodeError || (initialNodeRead && !initialNode)) && (
        <div role="alert" className="rounded border p-3 text-sm text-muted-foreground">
          The linked document or folder could not be opened with your current access.
          {initialNodeError && <Button variant="link" onClick={() => void retryInitialNode()}>Retry</Button>}
        </div>
      )}
      <FilePreviewDialog node={preview} onOpenChange={(o) => !o && setPreview(null)} />
      {revisionsFor && <RevisionsDialog
        key={revisionsFor.id}
        node={revisionsFor}
        onOpenChange={(o) => !o && setRevisionsFor(null)}
        onChanged={refresh}
      />}
      {shareFor && <ShareNodeDialog key={shareFor.id} node={shareFor} onOpenChange={(o) => !o && setShareFor(null)} />}
       </>}
    </div>
  );
}

function UnavailableSalesRegister({ icon, label }: { icon: React.ReactNode; label: string }) {
  return <Button variant="outline" className="justify-start" disabled title="No authorized register view is available yet">{icon} {label}</Button>;
}

function DocumentTagBadges({ tags }: { tags?: { label: string; is_active: boolean }[] }) {
  if (!tags?.length) return null;
  return <span className="mt-1 flex flex-wrap gap-1">
    {tags.map((tag) => <Badge key={tag.label} variant={tag.is_active ? "secondary" : "outline"}>
      {tag.label}{!tag.is_active && " (retired)"}
    </Badge>)}
  </span>;
}
