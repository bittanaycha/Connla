/**
 * Connla's mark: the well, drawn as one line icon so it inherits the ink of
 * whatever surface it sits on (sidebar home link, empty states).
 *
 * The 24-unit grid matches lucide. The brick joints are left out on purpose:
 * at the sidebar's 20px they merge into a solid block, while the courses
 * alone still read as masonry.
 */
export function WellMark({
	className,
	strokeWidth = 1.5,
}: {
	className?: string;
	strokeWidth?: number;
}) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={strokeWidth}
			strokeLinecap="round"
			strokeLinejoin="round"
			className={className}
			aria-hidden="true"
		>
			{/* windlass: beam, two uprights, centre shaft, crank */}
			<path d="M4 4.6h15.2" />
			<path d="M6.6 4.6v4.3" />
			<path d="M17.4 4.6v4.3" />
			<path d="M12 4.6v3.4" />
			<path d="M19.1 4.6v3h2" />
			{/* mouth and body */}
			<ellipse cx="12" cy="8.9" rx="7" ry="2.4" />
			<path d="M5 8.9v8.3c0 1.5 3.1 2.7 7 2.7s7-1.2 7-2.7V8.9" />
			{/* brick courses */}
			<path d="M5 11.9c1.6.9 4.2 1.4 7 1.4s5.4-.5 7-1.4" />
			<path d="M5 15.1c1.6.9 4.2 1.4 7 1.4s5.4-.5 7-1.4" />
		</svg>
	);
}
