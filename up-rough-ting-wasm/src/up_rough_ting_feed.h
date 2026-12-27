/* up_rough_ting_feed.h - the way from the voice section to the main effect of the kit */
#ifndef UP_ROUGH_TING_FEED_H
#define UP_ROUGH_TING_FEED_H

/* The next frames for the main effect, 16 bits at the rate of the page, times gain; left 0 = silence. Call it for every frame
 * that is rendered, also for silence, so the voice keeps its distance to the kit. */
void ur_feed(const short *left, const short *right, int frames, float gain);

#endif
