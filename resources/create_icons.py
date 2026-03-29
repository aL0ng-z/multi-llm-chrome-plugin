from PIL import Image, ImageDraw
import os

def create_icon(size):
    """创建图标"""
    # 创建图像（带透明背景）
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # 计算比例
    padding = max(1, size // 32)
    corner_radius = size // 8

    # 绘制渐变背景（模拟渐变用多层矩形）
    for i in range(size):
        # 从 #6c9aff 到 #a855f7 的渐变
        ratio = i / size
        r = int(108 + (168 - 108) * ratio)
        g = int(154 + (85 - 154) * ratio)
        b = int(255 + (247 - 255) * ratio)
        draw.line([(0, i), (size, i)], fill=(r, g, b, 255))

    # 绘制分割线
    line_color = (255, 255, 255, 80)
    line_width = max(1, size // 32)

    # 垂直线
    draw.line([(size//2, padding*4), (size//2, size - padding*4)],
              fill=line_color, width=line_width)
    # 水平线
    draw.line([(padding*4, size//2), (size - padding*4, size//2)],
              fill=line_color, width=line_width)

    # 绘制四个聊天气泡
    bubble_margin = size // 16
    bubble_padding = size // 8
    half = size // 2

    # 气泡位置和颜色
    bubbles = [
        # (x1, y1, x2, y2, fill_alpha)
        (bubble_margin, bubble_margin + bubble_padding,
         half - bubble_margin, half - bubble_margin, 230),  # 左上
        (half + bubble_margin, bubble_margin + bubble_padding,
         size - bubble_margin, half - bubble_margin, 180),  # 右上
        (bubble_margin, half + bubble_margin,
         half - bubble_margin, size - bubble_margin - bubble_padding, 180),  # 左下
        (half + bubble_margin, half + bubble_margin,
         size - bubble_margin, size - bubble_margin - bubble_padding, 230),  # 右下
    ]

    for x1, y1, x2, y2, alpha in bubbles:
        # 圆角矩形气泡
        corner = size // 16
        draw.rounded_rectangle([x1, y1, x2, y2], radius=corner,
                              fill=(255, 255, 255, alpha))

        # 绘制气泡内的线条（模拟文字）
        line_y1 = y1 + (y2 - y1) // 3
        line_y2 = y1 + 2 * (y2 - y1) // 3
        line_width_text = max(1, size // 64)

        # 两条线模拟文字
        text_color = (108, 154, 255, 200) if alpha > 200 else (255, 255, 255, 200)
        margin_x = (x2 - x1) // 4

        draw.line([(x1 + margin_x, line_y1), (x2 - margin_x, line_y1)],
                 fill=text_color, width=line_width_text)
        draw.line([(x1 + margin_x, line_y2), (x2 - margin_x//2, line_y2)],
                 fill=text_color, width=line_width_text)

    return img

def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))

    for size in [16, 48, 128]:
        img = create_icon(size)
        output_file = os.path.join(script_dir, f'icon{size}.png')
        img.save(output_file, 'PNG')
        print(f'✓ 已生成 icon{size}.png ({size}x{size})')

    print('\n所有图标生成完成！')

if __name__ == '__main__':
    main()
