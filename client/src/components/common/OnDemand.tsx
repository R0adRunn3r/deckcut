import { Component, Suspense, type ReactNode } from "react";
import { isMissingPart, tellIfPartMissing } from "@/helpers/missingPart";

interface Props {
    children: ReactNode;
    fallback?: ReactNode;
    /** The part failed to load: close whatever opened it, so the user can try again */
    onMissing?: () => void;
}

/**
 * Suspense and error boundary for a lazily loaded part of the app. If its file fails to load, renders
 * nothing and shows one notice; any other error is rethrown.
 */
export class OnDemand extends Component<Props, { error: unknown }> {
    state = { error: null as unknown };

    static getDerivedStateFromError(error: unknown) {
        return { error };
    }

    componentDidCatch(error: unknown) {
        if (tellIfPartMissing(error)) this.props.onMissing?.();
    }

    render() {
        const { error } = this.state;
        if (error !== null) {
            if (!isMissingPart(error)) throw error;
            return null;
        }
        return <Suspense fallback={this.props.fallback ?? null}>{this.props.children}</Suspense>;
    }
}
