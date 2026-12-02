You are producing reference images for a 3D modeling pipeline (image-to-3D). Use the image-generator subagent.

Reference: ref-sheet.jpeg (multi-view sheet) and ref-back.jpeg (rear view) in the current directory show the design to follow: a 6x6 Soviet-style military cargo truck, olive/brown camouflage with heavy rust, white number "718" with a star on the cab doors, torn olive canvas tarp over a steel-sided cargo bed, rear of the bed packed with wooden ammo crates and steel oil drums.

Design direction: a REALISTIC ABANDONED truck. Keep the overall design, proportions and color scheme of the reference, but you may refine details toward realism: faded and chipped paint, rust streaks, dust and dried mud, flat/deflated tires, cracked glass. The canvas tarp must fully cover the cargo bed top and sides (it is worn, stained and frayed at the edges, but with NO large see-through holes in the top or sides). The rear opening shows the cargo (ammo crates, drums) behind a raised tailgate.

LIGHTING IS CRITICAL (these images become albedo textures): flat, even, diffuse overcast lighting like a photogrammetry capture or albedo pass. No directional sunlight, no specular highlights or shiny spots, no strong ambient-occlusion darkening, no cast shadow on the ground. Top surfaces (hood, cab roof, tarp roof) must have the SAME brightness as side surfaces. Plain uniform light grey background (#C8C8C8), no ground plane, no text labels.

Camera: strict orthographic views, no perspective distortion, whole truck in frame with margin, truck centered, same scale in every view.

Generate FIVE separate images, one view each, and save them in the current directory with exactly these names:
- view-left.png  (left side, truck front pointing LEFT of image) — generate this FIRST
- view-right.png (right side, front pointing RIGHT)
- view-front.png (straight front)
- view-back.png  (straight rear)
- view-top.png   (straight down from above, front pointing UP)
After view-left.png exists, pass it as an additional reference image for the other four so all five depict the exact same truck (same markings, same damage, same tarp shape). Landscape aspect ratio for left/right/top, any reasonable aspect for front/back. When done, list the saved file paths.
