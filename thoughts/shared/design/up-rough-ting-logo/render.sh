#!/bin/zsh
# renders every draft at 1200/320/120 on dark and light, plus a contact sheet
S=/private/tmp/claude-501/s/929131740967/scratchpad/tinglogo; W=$S/work; cd $W; rm -f *.png
for k in A B C; do
  for w in 1200 320 120; do
    rsvg-convert -w $w -b '#161614' up-rough-ting-$k-colour-on-dark.svg -o $k-colour-dark-$w.png
    rsvg-convert -w $w -b '#e9e2d0' up-rough-ting-$k-colour-on-light.svg -o $k-colour-light-$w.png
    rsvg-convert -w $w -b '#161614' up-rough-ting-$k-single-colour-pale.svg -o $k-single-dark-$w.png
    rsvg-convert -w $w -b '#e9e2d0' up-rough-ting-$k-single-colour-dark.svg -o $k-single-light-$w.png
  done
done
rows=()
for k in A B C; do
  magick \( $k-colour-dark-1200.png -resize 600x \) \( $k-colour-light-1200.png -resize 600x \) \( $k-single-dark-1200.png -resize 600x \) \( $k-single-light-1200.png -resize 600x \) +append big-$k.png
  magick \( $k-colour-dark-320.png $k-colour-dark-120.png -background '#161614' -gravity center -append -extent 600x200 \) \( $k-colour-light-320.png $k-colour-light-120.png -background '#e9e2d0' -gravity center -append -extent 600x200 \) \( $k-single-dark-320.png $k-single-dark-120.png -background '#161614' -gravity center -append -extent 600x200 \) \( $k-single-light-320.png $k-single-light-120.png -background '#e9e2d0' -gravity center -append -extent 600x200 \) +append small-$k.png
  magick -size 2400x40 xc:'#161614' -fill '#f8f6f0' -pointsize 24 -gravity west -annotate +16+0 "$k    full colour on dark  /  full colour on light  /  single colour on dark  /  single colour on light    (below: 320 px and 120 px wide)" label-$k.png
  rows+=(label-$k.png big-$k.png small-$k.png)
done
magick $rows -append overview.png
