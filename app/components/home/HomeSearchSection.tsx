"use client";

import { useState, type ReactNode } from "react";
import { SurahResult } from "@types";
import { HomeContinueReadingCard } from "@components/home/HomeContinueReadingCard";
import { HomeSearch } from "@components/home/HomeSearch";
import { HomeActivity } from "@components/home/HomeActivity";

type Props = {
  surahs: SurahResult[];
  heading: ReactNode;
};

export const HomeSearchSection = ({ surahs, heading }: Props) => {
  const [query, setQuery] = useState("");
  const isFiltering = query.trim().length > 0;

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="home-reading-title" className="min-w-0">
        {isFiltering ? heading : (
          <HomeActivity heading={heading}>
            <div className="fq-hover-card lg:h-full">
              <HomeContinueReadingCard surahs={surahs} />
            </div>
          </HomeActivity>
        )}
      </section>
      <HomeSearch surahs={surahs} query={query} onQueryChange={setQuery} />
    </div>
  );
};
