# 把一个目录里的 frame-000.png… 合成 mp4（H.264），用 Blender 自带的 FFmpeg，开发机不用另装（#135）
#   blender -b --factory-startup -P tools/lib/frames2mp4.py -- 帧目录 输出.mp4 [帧率]
import bpy, os, sys

args = sys.argv[sys.argv.index('--') + 1:]
src, out = os.path.abspath(args[0]), os.path.abspath(args[1])
fps = int(args[2]) if len(args) > 2 else 24
frames = sorted(f for f in os.listdir(src) if f.startswith('frame-') and f.endswith('.png'))
if not frames:
    sys.exit(f'{src} 里没有 frame-*.png')

scene = bpy.context.scene
img = bpy.data.images.load(os.path.join(src, frames[0]))
w, h = img.size
seq = scene.sequence_editor_create()
strips = seq.strips if hasattr(seq, 'strips') else seq.sequences   # Blender 5 改名 strips
strip = strips.new_image('frames', os.path.join(src, frames[0]), channel=1, frame_start=1)
for f in frames[1:]:
    strip.elements.append(f)
scene.frame_start, scene.frame_end = 1, len(frames)
scene.render.fps = fps
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = w, h, 100
if hasattr(scene.render.image_settings, 'media_type'):
    scene.render.image_settings.media_type = 'VIDEO'          # Blender 5：视频输出要先切到 VIDEO
scene.render.image_settings.file_format = 'FFMPEG'
scene.render.ffmpeg.format = 'MPEG4'
scene.render.ffmpeg.codec = 'H264'
scene.render.ffmpeg.constant_rate_factor = 'HIGH'
scene.render.filepath = out
scene.render.use_file_extension = False
bpy.ops.render.render(animation=True)
print('WROTE', out)
