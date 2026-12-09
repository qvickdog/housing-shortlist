# How applicants are scored

Everyone starts at **35**, and the score is capped between **0 and 100**. The 7 screening questions carry 75 of the points, because they decide whether a takeover can actually happen in time.

- A clear **yes** adds the question's points. A clear **no** subtracts the same amount.
- An **unanswered** question adds and subtracts nothing. A blank means "ask them", not "bad applicant".
- "Likely" answers (for example, they mention income but not the building's requirements) count as unanswered.
- Yes to all 7 lands at 100. Someone who hasn't answered anything sits at 35 until they reply.

## The 7 screening questions (up to 75 points)

The rule behind the weights: the more a "no" would end the takeover on its own, the more the question is worth.

| Question | Yes | No | Why this weight |
| --- | --- | --- | --- |
| Meets the building's requirements (income, credit, guarantor) | +14 | −14 | A hard gate. If the building won't approve them, nothing else matters. |
| Lease can start Jan 25 to Feb 1 | +14 | −14 | A hard gate. Feb 1 is firm: any later start is a no. Up to 3 days early still counts. |
| Free on the viewing day (Sat 10am to 2pm), virtual or in person | +12 | −12 | There is one viewing day. Missing it delays everything, but a follow-up viewing is possible. |
| Will apply to the building right away | +12 | −12 | Speed matters against a fixed deadline. |
| Wants to stay past Aug 1 | +10 | −10 | Important for continuity, but it doesn't block the takeover. |
| Interested in seeing the apartment | +8 | −8 | A basic signal of interest. Almost everyone says yes, so it separates people less. |
| Would buy the existing shelving | +5 | −5 | Nice to have, and it shouldn't decide who gets the place. |

## Smaller adjustments and red flags

| Signal | Points | Why |
| --- | --- | --- |
| Left a phone number | +2 | Easier to reach on viewing day. |
| Message of 300+ characters | +3 | Thoughtful notes tend to mean serious applicants. Kept small so good writers don't outrank good fits. |
| Message under 80 characters | −10 | One-liners rarely turn into applications. |
| Generic "Is this still available?" | −5 | Usually copy-pasted to many listings. |
| Looks like someone advertising their own room | −30 | Not an applicant. Sinks it without hiding it. |
| Scam patterns (wire transfer, overseas, mail the keys, deposit before viewing) | −50 | Classic rental-scam signs. |

## Shown but not scored

Role, age, income amount, pets, number of people and "why this place" appear as columns but never change the score.

- **Age, occupation, partners or children:** New York City's fair-housing law protects these characteristics, so the tool doesn't rank on them.
- **Income amount:** the building decides who qualifies. The score uses the yes/no requirements answer rather than comparing salaries.
- **Pets and multiple occupants:** shown as warning tags with no points. Whether they're allowed depends on the building's rules.
- **Why this place:** a personal judgment for the person choosing, not a number.

## Worked examples (sample applicants)

| Applicant | What they said | Calculation | Score |
| --- | --- | --- | --- |
| Maya | Yes to all 7, long message, phone number | 35 + 75 + 3 + 2 = 115, capped | 100 |
| Luis | Yes to 6 in a numbered reply, no to shelving | 35 + 70 − 5 + 3 = 103, capped | 100 |
| Priya and Ben | Want to view, have a guarantor; can't do Saturday, want March, have their own furniture | 35 + 8 + 14 − 12 − 14 − 5 | 26 |
| Jordan | "Is this still available?" | 35 − 10 − 5 | 20 |
| Sam | Abroad, offers a wire transfer, wants the keys mailed | 35 − 50, floored | 0 |

## Limits

- Extraction uses fixed text patterns, not AI. Unusual wording can be missed, which leaves a blank (no points) rather than a wrong answer.
- Scores above about 90 are effectively tied. Sort by the screening columns to break ties.
- The weights live in one list (`CORE`) near the top of the scoring section in `app.js`.
