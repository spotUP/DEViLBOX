/*
 * PanelScan.h — where a view's controls are, for the checks: upstream's views have no call that says it, but every one has a
 * private hitAt(point) that answers which control is under the mouse. An explicit instantiation may name private members
 * ([temp.spec.general]), so a scan can ask it without a change to the view.
 *
 *   std::pair<int, int> lemusHitOf(const View&, juce::Point<float>);
 *   template struct LemusHitAt<&View::hitAt>;
 *   const auto places = lemusPlaces(w, h, [&](juce::Point<float> at) { return lemusHitOf(view, at); });
 */
#pragma once

#include <juce_gui_basics/juce_gui_basics.h>
#include <map>
#include <utility>
#include <vector>

template <auto HitAt> struct LemusHitAt;
template <typename View, typename Hit, Hit (View::*HitAt)(juce::Point<float>) const>
struct LemusHitAt<HitAt>
{
    friend std::pair<int, int> lemusHitOf(const View& view, juce::Point<float> at)
    {
        const auto hit = (view.*HitAt)(at);
        return {int(hit.kind), hit.index};
    }
};

// For a view that has no hitAt, only a hover: its two private members say where the mouse is.
//   std::pair<int, int> lemusHoverOf(const View&);
//   template struct LemusHover<&View::m_hover, &View::m_hoverIndex>;
template <auto Kind, auto Index> struct LemusHover;
template <typename View, typename Hit, Hit View::*Kind, int View::*Index>
struct LemusHover<Kind, Index>
{
    friend std::pair<int, int> lemusHoverOf(const View& view) { return {int(view.*Kind), view.*Index}; }
};

// Every {kind, index} the view answers now, with the middle of its points on their longest row
using LemusPlaces = std::map<std::pair<int, int>, juce::Point<float>>;

template <typename HitOf>
LemusPlaces lemusPlaces(int width, int height, HitOf hitOf)
{
    constexpr int step = 6;
    struct Rows { int longest = 0; std::vector<juce::Point<float>> middles; };
    std::map<std::pair<int, int>, Rows> found;
    for (int y = 1; y < height; y += step)
    {
        std::pair<int, int> run{-1, -1};
        for (int x = 1, from = 1;; x += step)
        {
            const bool inside = x < width;
            const auto hit = inside ? hitOf(juce::Point<float>(float(x), float(y))) : std::pair<int, int>{-1, -1};
            if (inside && x > from && hit == run) continue;
            if (x > from)
            {
                auto& rows = found[run];
                if (x - from > rows.longest)
                {
                    rows.longest = x - from;
                    rows.middles.clear();
                }
                if (x - from == rows.longest) rows.middles.push_back({float(from + x - step) / 2, float(y)});
            }
            if (!inside) break;
            run = hit;
            from = x;
        }
    }
    LemusPlaces places;
    for (const auto& [hit, rows] : found) places[hit] = rows.middles[rows.middles.size() / 2];
    return places;
}
