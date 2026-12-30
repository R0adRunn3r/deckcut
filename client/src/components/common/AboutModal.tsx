import { useEffect, useId, useState } from 'react';
import { Modal, ModalHeader, ModalBody } from 'flowbite-react';
import { logoSvg as logo } from "@/assets";
import { gameIdentities } from "@/games/descriptions";
import { LinkedText } from "@/components/Games/PictureNotice";
import { aboutGamesStrings } from "@/components/Games/strings";
import { AppLinks } from "./AppLinks";

interface AboutModalProps {
    isOpen: boolean;
    onClose: () => void;
}

/** Games with a notice to show, for themselves or for their picture source. */
const gamesAsking = () => gameIdentities().flatMap(({ id, name, notices }) => ('none' in notices ? [] : [{ id, name, about: notices.about }]));

function GamesAndSources({ asking }: { asking: ReturnType<typeof gamesAsking> }) {
    const headingId = useId();
    return (
        <section aria-labelledby={headingId} className="pt-4 border-t border-gray-200 dark:border-gray-600">
            <h4 id={headingId} className="text-sm font-medium text-gray-900 dark:text-white">{aboutGamesStrings.heading}</h4>
            <dl className="mt-2 space-y-3 text-xs text-gray-600 dark:text-gray-300">
                {asking.map(({ id, name, about }) => (
                    <div key={id}>
                        <dt className="font-medium text-gray-900 dark:text-white">{name}</dt>
                        <dd className="mt-0.5 wrap-break-word"><LinkedText text={about} /></dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}

export function AboutModal({ isOpen, onClose }: AboutModalProps) {
    const [version, setVersion] = useState<string>('');
    const [channel, setChannel] = useState<string>('');
    const asking = gamesAsking();

    const isElectron = typeof window !== 'undefined' && !!window.electronAPI;

    useEffect(() => {
        if (!isElectron || !isOpen) return;

        const fetchInfo = async () => {
            try {
                const [v, c] = await Promise.all([
                    window.electronAPI!.getAppVersion(),
                    window.electronAPI!.getUpdateChannel(),
                ]);
                setVersion(v);
                setChannel(c);
            } catch (e) {
                console.error('Failed to get app info:', e);
            }
        };
        fetchInfo();
    }, [isElectron, isOpen]);

    return (
        <Modal show={isOpen} onClose={onClose} size="md" dismissible>
            <ModalHeader>About Deckcut</ModalHeader>
            <ModalBody>
                <div className="space-y-4">
                    <div className="text-center">
                        <img
                            src={logo}
                            alt="Deckcut"
                            className="h-16 mx-auto mb-3"
                        />
                        <p className="text-sm text-gray-600 dark:text-gray-300">
                            Lay out game cards on print sheets: add them from a list or from your
                            own pictures, adjust them, and export print-ready PDFs.
                        </p>
                    </div>

                    {isElectron ? (
                        <div className="bg-gray-100 dark:bg-gray-800 rounded-lg p-4 space-y-2">
                            <div className="flex justify-between items-center">
                                <span className="text-sm text-gray-600 dark:text-gray-400">Version</span>
                                <span className="text-sm font-medium text-gray-800 dark:text-gray-200">
                                    v{version}
                                </span>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-sm text-gray-600 dark:text-gray-400">Update Channel</span>
                                <span className={`text-sm font-medium ${channel === 'stable' ? 'text-green-600' : 'text-blue-600'}`}>
                                    {channel === 'stable' ? 'Stable' : 'Latest'}
                                </span>
                            </div>
                        </div>
                    ) : (
                        <p className="text-center text-sm text-gray-600 dark:text-gray-300">Version {__APP_VERSION__}</p>
                    )}

                    <AppLinks />

                    {asking.length > 0 && <GamesAndSources asking={asking} />}

                    <div className={`text-center text-xs text-gray-500 dark:text-gray-300 pt-2 border-t border-gray-200 ${asking.length > 0 ? 'dark:border-gray-600' : 'dark:border-gray-700'}`}>
                        <p>
                            Free software under the{" "}
                            <LinkedText text={[{ label: "AGPL-3.0 license", url: `${import.meta.env.BASE_URL}LICENSE.txt` }]} />:{" "}
                            <LinkedText text={[{ label: "source code", url: __APP_SOURCE__ }]} />.
                        </p>
                        <p className="mt-1">Community fork of Proxxied (proxies-at-home).</p>
                        <p className="mt-1">Not affiliated with proxxied.com or with the publisher of any game.</p>
                    </div>
                </div>
            </ModalBody>
        </Modal>
    );
}

