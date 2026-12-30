/** Picture loading for the import worker, the PDF export and the image export. Usable in workers. */
import { ownerOfPicture, sourceInfo } from "@/games/descriptions";
import { resolveImageUrl, unwrapProxiedUrl, type ImageUrlContext } from "./imageUrl";

export interface PictureContext extends ImageUrlContext {
    relayUrl: string | null;
}

/** Its message is shown to the user. */
export class PictureError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "PictureError";
    }
}

const TRIES = 3;
/** Before the second try; doubles for each further one */
const FIRST_PAUSE_MS = 250;

/** Whether retrying is pointless: a client error other than a timeout or a rate limit. */
const isRefusal = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 429;

export interface Tries {
    /** Attempts per address; default: 3 */
    tries?: number;
    /** Bypasses the browser's cache, which may also hold a "not found" answer */
    askAgain?: boolean;
}

/**
 * Fetches the address as given. An HTML page is an error even with a 200 status.
 * @param elsewhere another address can be tried: a refusal is not retried here
 */
export async function fetchPicture(address: string, { tries = TRIES, askAgain = false, elsewhere = false }: Tries & { elsewhere?: boolean } = {}): Promise<Blob> {
    let failure = new PictureError("The image could not be downloaded");
    for (let tried = 0; tried < tries; tried++) {
        if (tried > 0) {
            // Jitter, to spread the retries of pictures that failed together
            const pause = FIRST_PAUSE_MS * 2 ** (tried - 1) + Math.random() * (FIRST_PAUSE_MS / 4);
            await new Promise((resolve) => setTimeout(resolve, pause));
        }
        let status: number;
        try {
            const response = await (askAgain ? fetch(address, { cache: "reload" }) : fetch(address));
            if (response.ok) {
                const blob = await response.blob();
                if (!/^(text\/html|application\/xhtml)/i.test(blob.type)) return blob;
                throw new PictureError("The image file could not be decoded");
            }
            status = response.status;
        } catch (error) {
            if (error instanceof PictureError) throw error;
            failure = new PictureError("The image could not be downloaded");
            continue;
        }
        failure = new PictureError(`The image server answered ${status}`);
        if (elsewhere && isRefusal(status)) break;
    }
    throw failure;
}

/** Tries the stored address, then the source's alternatives for the same picture. Rejects with the first address's error. */
export async function loadPicture(address: string, context: PictureContext, { tries, askAgain }: Tries = {}): Promise<Blob> {
    const stored = unwrapProxiedUrl(address);
    const source = sourceInfo(ownerOfPicture(stored)?.source)?.source;
    const addresses = [address, ...(source?.alternatives?.(stored) ?? [])]
        .map((one) => resolveImageUrl(one, context))
        .filter((one): one is string => !!one);
    let failure: unknown;
    for (const [i, one] of addresses.entries()) {
        try {
            return await fetchPicture(one, { tries, askAgain, elsewhere: i < addresses.length - 1 });
        } catch (error) {
            failure ??= error;
        }
    }
    throw failure ?? new PictureError("No image source");
}
