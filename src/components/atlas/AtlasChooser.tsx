"use client";

import { useEffect, useRef } from "react";

export type ChooserCopy = {
	heading: string;
	lede: string;
	ride: { label: string; description: string };
	explore: { label: string; description: string };
};

/**
 * The #atlas entry: a city preview with two equal choices. Wheel and touch
 * keep native page scrolling until a choice, and exactly one canvas is mounted
 * behind this card.
 */
export default function AtlasChooser({ onRide, onExplore, copy }: {
	onRide: () => void;
	onExplore: () => void;
	copy: ChooserCopy;
}) {
	const ride = useRef<HTMLButtonElement>(null);

	// The first control takes focus so the keyboard starts on the ride.
	useEffect(() => {
		ride.current?.focus({ preventScroll: true });
	}, []);

	return (
		<div className="atlas-chooser" role="group" aria-labelledby="atlas-chooser-heading">
			<div className="atlas-chooser-card">
				<span className="kicker">The Atlas</span>
				<h1 id="atlas-chooser-heading">{copy.heading}</h1>
				<p className="atlas-chooser-lede">{copy.lede}</p>
				<div className="atlas-chooser-options">
					<button type="button" className="atlas-choice" ref={ride} onClick={onRide}>
						<b>{copy.ride.label}</b>
						<span>{copy.ride.description}</span>
					</button>
					<button type="button" className="atlas-choice" onClick={onExplore}>
						<b>{copy.explore.label}</b>
						<span>{copy.explore.description}</span>
					</button>
				</div>
			</div>
		</div>
	);
}
