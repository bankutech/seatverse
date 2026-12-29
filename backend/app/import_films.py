"""Import editorial records from JSON. The default catalogue uses public film facts and links to official trailers."""

import json
import sys
from pathlib import Path
from sqlalchemy.dialects.postgresql import insert
from .database import SessionLocal
from .routers.films import Movie, Film
import re

FEATURES = [
    (
        "rrr",
        "RRR",
        "Telugu",
        "2022-03-25",
        "Action · Drama",
        "S. S. Rajamouli",
        "N. T. Rama Rao Jr., Ram Charan",
        "NgBoMJy386M",
        "Two men become friends in colonial Delhi, unaware that their missions put them on opposite sides.",
    ),
    (
        "laapataa-ladies",
        "Laapataa Ladies",
        "Hindi",
        "2024-03-01",
        "Comedy · Drama",
        "Kiran Rao",
        "Nitanshi Goel, Pratibha Ranta, Sparsh Shrivastava",
        "hGM87LCJxRc",
        "A mix-up aboard a train separates two newly married women from their families and opens unexpected paths for both.",
    ),
    (
        "kantara",
        "Kantara",
        "Kannada",
        "2022-09-30",
        "Drama · Thriller",
        "Rishab Shetty",
        "Rishab Shetty, Sapthami Gowda",
        "8mrVmf239GU",
        "A village in coastal Karnataka clashes with a forest officer over land, tradition and belonging.",
    ),
    (
        "vikram",
        "Vikram",
        "Tamil",
        "2022-06-03",
        "Action · Thriller",
        "Lokesh Kanagaraj",
        "Kamal Haasan, Fahadh Faasil, Vijay Sethupathi",
        "OKBMCL-frPU",
        "A covert investigation into a series of killings draws an agent into a conflict over a missing shipment.",
    ),
    (
        "manjummel-boys",
        "Manjummel Boys",
        "Malayalam",
        "2024-02-22",
        "Adventure · Drama",
        "Chidambaram",
        "Soubin Shahir, Sreenath Bhasi",
        "id848Ww1YLo",
        "A holiday in Kodaikanal turns into a rescue mission when a friend falls into a deep cave.",
    ),
]


def sync(records):
    with SessionLocal.begin() as db:
        for slug, record in records.items():
            if not re.fullmatch("[a-z0-9-]{1,100}", slug):
                raise ValueError("Invalid film identifier")
            m = Movie.model_validate(record)
            data = dict(
                title=m.title,
                language=m.language,
                release=m.release.isoformat(),
                details=m.model_dump(exclude={"title", "language", "release"}),
            )
            stmt = insert(Film).values(slug=slug, **data)
            db.execute(stmt.on_conflict_do_update(index_elements=["slug"], set_=data))


if __name__ == "__main__":
    if len(sys.argv) > 1:
        sync(json.loads(Path(sys.argv[1]).read_text("utf8")))
    else:
        sync(
            {
                slug: dict(
                    title=title,
                    language=language,
                    release=release,
                    genre=genre,
                    director=director,
                    cast=cast,
                    trailer=video,
                    origin="IN",
                    synopsis=story,
                    source="https://www.youtube.com/watch?v=" + video,
                )
                for slug, title, language, release, genre, director, cast, video, story in FEATURES
            }
        )
