import { publicPlaces } from "@/content/public-places";
import styles from "./PublicPlaces.module.css";

export default function PublicPlaces() {
	return (
		<section className="public-food" aria-labelledby="public-food-title">
			<div className="wrap">
				<div className="sec-head">
					<div>
						<span className="kicker">Around Chicago</span>
						<h2 id="public-food-title">Public food lists</h2>
					</div>
				</div>
				<p className={styles.intro}>Public rankings, separate from Aditya’s recommendations. Snapshot checked {publicPlaces.checked_on}.</p>
				<div className={styles.lists}>
					{publicPlaces.collections.map((collection) => {
						const places = publicPlaces.places.filter((place) => place.collection === collection.id);
						return (
							<details className={styles.list} key={collection.id}>
								<summary>
									<span>{collection.title}</span>
									<span className={styles.count}>{places.length} places</span>
								</summary>
								<p>{collection.description} {collection.period}.</p>
								<ol>
									{places.map((place) => (
										<li key={place.id}>
											<a href={place.website}>{place.name} ↗</a>
											<span>{place.neighborhood} · {place.address}</span>
											{place.notice ? <p>{place.notice}</p> : null}
										</li>
									))}
								</ol>
								<a href={collection.url}>View ranking source ↗</a>
							</details>
						);
					})}
				</div>
			</div>
		</section>
	);
}
