import cairosvg
import os

# 获取当前目录
script_dir = os.path.dirname(os.path.abspath(__file__))
svg_path = os.path.join(script_dir, 'icon.svg')

# 转换 SVG 为三种尺寸的 PNG
for size in [16, 48, 128]:
    output_file = os.path.join(script_dir, f'icon{size}.png')
    try:
        cairosvg.svg2png(
            url=svg_path,
            write_to=output_file,
            output_width=size,
            output_height=size
        )
        print(f'✓ 已生成 icon{size}.png ({size}x{size})')
    except Exception as e:
        print(f'✗ icon{size}.png 失败: {e}')

print('\n所有图标生成完成！')
