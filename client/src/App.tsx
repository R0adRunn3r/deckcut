import { Loader, UpdateNotification, AboutModal } from "@/components/common";
import { lazy, useEffect, useState } from "react";
import { ImageProcessor } from "@/helpers/imageProcessor";
import { replaceMissingCardbacks } from "@/helpers/missingCardbacks";
import { useShareUrl } from "@/hooks/useShareUrl";

import { db } from "@/db";
import { useProjectStore, useUserPreferencesStore } from "@/store";
import { openAnotherProject, openingStartProject } from "@/store/projectStore";

const ProxyBuilderPage = lazy(() => import("@/pages/ProxyBuilderPage"));

function App() {
  const [showAbout, setShowAbout] = useState(false);

  useShareUrl();

  useEffect(() => {
    let isCancelled = false;

    const initProject = async () => {
      const existingProjectId = useProjectStore.getState().currentProjectId;
      if (existingProjectId) return;

      await replaceMissingCardbacks();
      await useProjectStore.getState().loadProjects();
      await useUserPreferencesStore.getState().load();

      // Checked again: another run may have opened a project during the loads
      if (isCancelled || useProjectStore.getState().currentProjectId) return;

      const { projects } = useProjectStore.getState();

      let userPrefs = await db.userPreferences.get('default');
      if (!userPrefs) {
        await db.userPreferences.add({
          id: 'default',
          settings: {},
          favoriteCardbacks: [],
        });
        userPrefs = await db.userPreferences.get('default');
      }

      let targetProjectId: string | undefined;

      if (userPrefs?.lastProjectId) {
        const exists = projects.find(p => p.id === userPrefs!.lastProjectId);
        if (exists) {
          targetProjectId = userPrefs.lastProjectId;
        }
      }

      if (!targetProjectId && projects.length > 0) {
        targetProjectId = projects[0].id;
      }

      if (!targetProjectId) {
        if (isCancelled) return;
        targetProjectId = await useProjectStore.getState().createProject('My Project');
      }

      if (!isCancelled) {
        await useProjectStore.getState().switchProject(targetProjectId);
        // Another tab may have deleted it by now
        await openAnotherProject(null);
      }
    };

    openingStartProject(initProject());

    return () => { isCancelled = true; };
  }, []);

  useEffect(() => {
    if (window.electronAPI?.onShowAbout) {
      window.electronAPI.onShowAbout(() => {
        setShowAbout(true);
      });
    }

    const handleOpenAbout = () => setShowAbout(true);
    window.addEventListener('open-about-modal', handleOpenAbout);

    ImageProcessor.getInstance().prewarm();

    return () => window.removeEventListener('open-about-modal', handleOpenAbout);
  }, []);

  return (
    <>
      <h1 className="sr-only">Deckcut — print-ready card sheets</h1>

      <Loader />
      <UpdateNotification />
      <AboutModal isOpen={showAbout} onClose={() => setShowAbout(false)} />

      <ProxyBuilderPage />
    </>
  );
}

export default App;

