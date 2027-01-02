import { useState, useMemo, useCallback, useEffect } from "react";
import { createPortal } from "react-dom";
import { Plus, Check, Trash2, Edit2, Share2, RefreshCw, AlertCircle } from "lucide-react";
import { useProjectStore, useSettingsStore } from "@/store";
import { SelectDropdown } from "@/components/common";
import { ModalBox } from "@/components/common/ModalBox";
import { Button, TextInput, Label, Modal, ModalHeader, ModalBody, ModalFooter } from "flowbite-react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/db";
import { createShare, getShareWarnings, shareLeavesOut } from "@/helpers/shareHelper";
import { useToastStore } from "@/store/toast";
import { useShallow } from "zustand/react/shallow";
import { useShareSync } from "@/hooks/useShareSync";
import { debugLog } from "@/helpers/debug";
import { useServerFeatures } from "@/store/serverStatus";
import { ProjectFileButtons } from "./ProjectFileButtons";

const LEFT_OUT_SHOWN_MS = 12_000;

export function ProjectSelector() {
    const projects = useProjectStore((state) => state.projects);
    const currentProjectId = useProjectStore((state) => state.currentProjectId);
    const switchProject = useProjectStore((state) => state.switchProject);
    const createProject = useProjectStore((state) => state.createProject);
    const deleteProject = useProjectStore((state) => state.deleteProject);
    const renameProject = useProjectStore((state) => state.renameProject);
    // Share links are stored by the Deckcut server: no server, no button
    const serverFeatures = useServerFeatures();

    const [isDropdownOpen, setIsDropdownOpen] = useState(false);

    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [createName, setCreateName] = useState("");

    const [isRenameModalOpen, setIsRenameModalOpen] = useState(false);
    const [renameName, setRenameName] = useState("");
    const [projectToRename, setProjectToRename] = useState<{ id: string; name: string } | null>(null);

    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const [projectToDelete, setProjectToDelete] = useState<{ id: string; name: string } | null>(null);

    const currentProject = projects.find((p) => p.id === currentProjectId);

    const handleSwitch = (id: string) => {
        if (id === currentProjectId) return;
        switchProject(id);
        setIsDropdownOpen(false);
    };

    const handleCreateProject = async () => {
        if (!createName.trim()) return;
        const newId = await createProject(createName);
        await switchProject(newId);
        setCreateName("");
        setIsCreateModalOpen(false);
        setIsDropdownOpen(false);
    };

    const handleRenameClick = (e: React.MouseEvent, project: { id: string; name: string }) => {
        e.stopPropagation();
        setProjectToRename(project);
        setRenameName(project.name);
        setIsRenameModalOpen(true);
        setIsDropdownOpen(false);
    };

    const confirmRename = async () => {
        if (projectToRename && renameName.trim()) {
            await renameProject(projectToRename.id, renameName);
            setIsRenameModalOpen(false);
            setProjectToRename(null);
            setRenameName("");
        }
    };

    const handleDeleteClick = (e: React.MouseEvent, project: { id: string; name: string }) => {
        e.stopPropagation();
        setProjectToDelete(project);
        setIsDeleteModalOpen(true);
        setIsDropdownOpen(false);
    };

    const confirmDelete = async () => {
        if (projectToDelete) {
            await deleteProject(projectToDelete.id);
            setProjectToDelete(null);
            setIsDeleteModalOpen(false);
        }
    };

    const cardsQuery = useLiveQuery(async () => {
        if (!currentProjectId) return [];
        const items = await db.cards.where('projectId').equals(currentProjectId).sortBy('order');
        // A front and its back share an order value; sortCards puts the front first
        const { sortCards } = await import('../../helpers/dbUtils');
        return sortCards(items);
    }, [currentProjectId]);
    const cards = useMemo(() => cardsQuery ?? [], [cardsQuery]);

    // Repairs projects whose fronts and backs do not share an order value
    useEffect(() => {
        if (currentProjectId) {
            import("../../helpers/dbUtils").then(({ rebalanceCardOrders }) => {
                rebalanceCardOrders(currentProjectId).catch(console.error);
            });
        }
    }, [currentProjectId]);

    const settings = useSettingsStore(useShallow((state) => ({
        pageSizePreset: state.pageSizePreset,
        columns: state.columns,
        rows: state.rows,
        dpi: state.dpi,
        bleedEdge: state.bleedEdge,
        bleedEdgeWidth: state.bleedEdgeWidth,
        withBleedSourceAmount: state.withBleedSourceAmount,
        withBleedTargetMode: state.withBleedTargetMode,
        withBleedTargetAmount: state.withBleedTargetAmount,
        noBleedTargetMode: state.noBleedTargetMode,
        noBleedTargetAmount: state.noBleedTargetAmount,
        darkenMode: state.darkenMode,
        darkenContrast: state.darkenContrast,
        darkenEdgeWidth: state.darkenEdgeWidth,
        darkenAmount: state.darkenAmount,
        darkenBrightness: state.darkenBrightness,
        darkenAutoDetect: state.darkenAutoDetect,
        perCardGuideStyle: state.perCardGuideStyle,
        guideColor: state.guideColor,
        guideWidth: state.guideWidth,
        guidePlacement: state.guidePlacement,
        cutGuideLengthMm: state.cutGuideLengthMm,
        cutLineStyle: state.cutLineStyle,
        cardSpacingMm: state.cardSpacingMm,
        cardPositionX: state.cardPositionX,
        cardPositionY: state.cardPositionY,
        useCustomBackOffset: state.useCustomBackOffset,
        cardBackPositionX: state.cardBackPositionX,
        cardBackPositionY: state.cardBackPositionY,
        // Some stored projects still have the single source preference instead of pictureSourceByGame
        activeTcg: state.activeTcg,
        pictureSourceByGame: state.pictureSourceByGame,
        preferredArtSource: (state as { preferredArtSource?: string }).preferredArtSource,
        globalLanguage: state.globalLanguage,
        autoImportTokens: state.autoImportTokens,
        mpcFuzzySearch: state.mpcFuzzySearch,
        showProcessingToasts: state.showProcessingToasts,
        sortBy: state.sortBy,
        sortOrder: state.sortOrder,
        filterManaCost: state.filterManaCost,
        filterColors: state.filterColors,
        filterTypes: state.filterTypes,
        filterCategories: state.filterCategories,
        filterFeatures: state.filterFeatures,
        filterMatchType: state.filterMatchType,
        exportMode: state.exportMode,
        decklistSortAlpha: state.decklistSortAlpha,
        twoSidedPrinting: state.twoSidedPrinting,
        twoSidedProfileId: state.twoSidedProfileId,
        twoSidedProfileCopy: state.twoSidedProfileCopy,
        twoSidedBacks: state.twoSidedBacks,
        twoSidedBackGuides: state.twoSidedBackGuides,
        perCardBackOffsets: state.perCardBackOffsets,
        registrationMarks: state.registrationMarks,
        registrationMarksPortrait: state.registrationMarksPortrait,
        defaultCardbackId: state.defaultCardbackId,
    })));

    const shareWarnings = useMemo(() => getShareWarnings(cards), [cards]);
    const hasWarnings = shareWarnings.length > 0;
    const shareableCount = useMemo(() => cards.filter(c => !c.linkedFrontId && !c.isUserUpload).length, [cards]);

    const handleShare = useCallback(async () => {
        // Lets pending database writes finish
        await new Promise(resolve => setTimeout(resolve, 50));

        // From the database: the live query may lag behind
        const latestCards = currentProjectId
            ? await db.cards.where('projectId').equals(currentProjectId).sortBy('order')
            : [];

        latestCards.sort((a, b) => {
            if (Math.abs(a.order - b.order) > 0.0001) return a.order - b.order;
            const aIsBack = !!a.linkedFrontId;
            const bIsBack = !!b.linkedFrontId;
            return Number(aIsBack) - Number(bIsBack);
        });


        if (latestCards.length === 0) {
            useToastStore.getState().showErrorToast('No cards to share');
            return;
        }

        debugLog(`[ProjectSelector] handleShare - Fetched ${latestCards.length} cards for Project ${currentProjectId}:`);
        debugLog(latestCards.map(c => `${c.name} (${c.order})`));
        try {
            const result = await createShare(latestCards, settings, currentProjectId ?? undefined);

            // Needed by the auto-sync
            if (currentProjectId) {
                await db.projects.update(currentProjectId, {
                    shareId: result.id,
                    lastSharedAt: Date.now(),
                });
            }

            await navigator.clipboard.writeText(result.url);
            const message = 'Share link copied to clipboard!';
            const leftOut = shareLeavesOut(result);
            const toasts = useToastStore.getState();
            if (leftOut) toasts.scheduleRemoval(toasts.addToast({ type: 'copy', message: `${message} (${leftOut})`, dismissible: true }), LEFT_OUT_SHOWN_MS);
            else toasts.showCopyToast(message);
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Failed to create share';
            useToastStore.getState().showErrorToast(message);
        }
    }, [settings, currentProjectId]);

    const { syncStatus } = useShareSync();

    return (
        <>
            <div className="flex flex-col gap-2">
                <SelectDropdown
                    isOpen={isDropdownOpen}
                    onToggle={() => setIsDropdownOpen(!isDropdownOpen)}
                    onClose={() => setIsDropdownOpen(false)}
                    buttonText={currentProject?.name || "Select Project"}
                    selectedLabel={currentProject?.name}
                    singleSelectMode={true}
                    className="w-full"
                >
                    <div className="flex flex-col p-1 gap-1 min-w-[220px]">
                        <div className="text-xs font-semibold text-gray-500 px-2 py-1 uppercase">
                            Your Projects
                        </div>

                        <div className="max-h-64 overflow-y-auto flex flex-col gap-1">
                            {projects.map((project) => (
                                <div
                                    key={project.id}
                                    onClick={() => handleSwitch(project.id)}
                                    className={`
                                        group flex items-center justify-between px-2 py-2 rounded-md cursor-pointer text-sm
                                        ${project.id === currentProjectId
                                            ? "bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300"
                                            : "hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                                        }
                                    `}
                                >
                                    <div className="flex items-center gap-2 truncate flex-1">
                                        {project.id === currentProjectId && <Check className="w-4 h-4 shrink-0" />}
                                        <span className={`truncate ${project.id !== currentProjectId ? 'pl-6' : ''}`}>
                                            {project.name}
                                        </span>
                                    </div>

                                    <div className="flex items-center opacity-0 group-hover:opacity-100 transition-opacity">
                                        <button
                                            onClick={(e) => handleRenameClick(e, project)}
                                            className="p-1.5 rounded hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-500 hover:text-blue-600 transition-colors"
                                            title="Rename Project"
                                        >
                                            <Edit2 className="w-3.5 h-3.5" />
                                        </button>

                                        {projects.length > 1 && (
                                            <button
                                                onClick={(e) => handleDeleteClick(e, project)}
                                                className="p-1.5 rounded hover:bg-red-100 text-gray-500 hover:text-red-500 transition-colors ml-1"
                                                title="Delete Project"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="h-px bg-gray-200 dark:bg-gray-600 my-1" />

                        <button
                            onClick={() => {
                                setIsCreateModalOpen(true);
                                setIsDropdownOpen(false);
                            }}
                            className="flex items-center gap-2 px-2 py-2 rounded-md hover:bg-blue-50 text-blue-600 dark:text-blue-400 dark:hover:bg-blue-900/20 text-sm font-medium transition-colors"
                        >
                            <Plus className="w-4 h-4" />
                            Create New Project...
                        </button>
                    </div>
                </SelectDropdown>

                {serverFeatures && (
                    <button
                        type="button"
                        onClick={handleShare}
                        disabled={shareableCount === 0}
                        title={
                            hasWarnings
                                ? shareWarnings.join(', ')
                                : shareableCount === 0
                                    ? 'No shareable cards'
                                    : 'Create a shareable link to this project'
                        }
                        className={`
                            w-full flex items-center justify-center gap-2 cursor-pointer rounded-md
                            bg-gray-300 hover:bg-gray-400 dark:bg-gray-600 dark:hover:bg-gray-500
                            disabled:opacity-60 disabled:cursor-not-allowed
                            px-4 py-2 text-gray-900 dark:text-white transition-colors
                            ${shareableCount === 0 ? '' : 'active:translate-y-[2px]'}
                        `.trim().replace(/\s+/g, ' ')}
                    >
                        <Share2 className="w-5 h-5" />
                        <span className="text-sm font-medium">Share Project</span>
                        {syncStatus === 'pending' && (
                            <span title="Changes pending sync">
                                <RefreshCw className="w-3.5 h-3.5 animate-spin text-gray-500 dark:text-gray-300" />
                            </span>
                        )}
                        {syncStatus === 'syncing' && (
                            <span title="Syncing...">
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            </span>
                        )}
    
                        {syncStatus === 'error' && (
                            <span title="Sync failed">
                                <AlertCircle className="w-3.5 h-3.5 text-red-300" />
                            </span>
                        )}
                        {hasWarnings && (
                            <span className="bg-yellow-400 text-black text-xs px-1.5 py-0.5 rounded-full font-medium">
                                !
                            </span>
                        )}
                    </button>
                )}

                <ProjectFileButtons />
            </div>

            <Modal
                show={isCreateModalOpen}
                onClose={() => setIsCreateModalOpen(false)}
                size="md"
            >
                <ModalHeader>Create New Project</ModalHeader>
                <ModalBody>
                    <div className="space-y-4">
                        <div>
                            <div className="mb-2 block">
                                <Label htmlFor="createProjectName">Project Name</Label>
                            </div>
                            <TextInput
                                id="createProjectName"
                                placeholder="My Awesome Deck"
                                value={createName}
                                onChange={(e) => setCreateName(e.target.value)}
                                autoFocus
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleCreateProject();
                                }}
                            />
                        </div>
                    </div>
                </ModalBody>
                <ModalFooter>
                    <div className="flex justify-end gap-2 w-full">
                        <Button color="gray" onClick={() => setIsCreateModalOpen(false)}>
                            Cancel
                        </Button>
                        <Button onClick={handleCreateProject} disabled={!createName.trim()}>
                            Create
                        </Button>
                    </div>
                </ModalFooter>
            </Modal>

            <Modal
                show={isRenameModalOpen}
                onClose={() => setIsRenameModalOpen(false)}
                size="md"
            >
                <ModalHeader>Rename Project</ModalHeader>
                <ModalBody>
                    <div className="space-y-4">
                        <div>
                            <div className="mb-2 block">
                                <Label htmlFor="renameProjectName">New Name</Label>
                            </div>
                            <TextInput
                                id="renameProjectName"
                                value={renameName}
                                onChange={(e) => setRenameName(e.target.value)}
                                autoFocus
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') confirmRename();
                                }}
                            />
                        </div>
                    </div>
                </ModalBody>
                <ModalFooter>
                    <div className="flex justify-end gap-2 w-full">
                        <Button color="gray" onClick={() => setIsRenameModalOpen(false)}>
                            Cancel
                        </Button>
                        <Button onClick={confirmRename} disabled={!renameName.trim()}>
                            Save
                        </Button>
                    </div>
                </ModalFooter>
            </Modal>

            {isDeleteModalOpen && createPortal(
                <div className="fixed inset-0 z-50 bg-gray-900/50 flex items-center justify-center">
                    <ModalBox label="Confirm Delete Project" onClose={() => setIsDeleteModalOpen(false)} className="bg-white dark:bg-gray-800 p-6 rounded shadow-md w-96 text-center">
                        <div className="mb-4 text-lg font-semibold text-gray-800 dark:text-white">
                            Confirm Delete Project
                        </div>
                        <div className="mb-5 text-lg font-normal text-gray-500 dark:text-gray-400">
                            Delete project "{projectToDelete?.name}"? <br />
                            This action cannot be undone. All cards in this project will be permanently deleted.
                        </div>
                        <div className="flex justify-center gap-4">
                            <Button
                                color="failure"
                                className="bg-red-600 hover:bg-red-700 text-white"
                                onClick={confirmDelete}
                            >
                                Yes, I'm sure
                            </Button>
                            <Button
                                color="gray"
                                onClick={() => setIsDeleteModalOpen(false)}
                            >
                                No, cancel
                            </Button>
                        </div>
                    </ModalBox>
                </div>,
                document.body
            )}
        </>
    );
}
